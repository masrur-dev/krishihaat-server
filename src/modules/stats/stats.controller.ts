import type { Request, Response } from "express";

import { User } from "../user/user.model";
import { Product } from "../product/product.model";
import { Order } from "../order/order.model";
import { HarvestBatch } from "../harvest-batch/harvest-batch.model";
import { expireOverdueBatches } from "../harvest-batch/harvest-batch.service";
import { Payment } from "../payment/payment.model";

export const getPublicStats = async (
  _req: Request,
  res: Response
): Promise<void> => {
  const [cropStats] = await Product.aggregate<{
    total: Array<{ count: number }>;
    available: Array<{ count: number }>;
    districts: Array<{ _id: string }>;
    categories: Array<{ _id: string }>;
  }>([
    {
      $facet: {
        total: [{ $count: "count" }],
        available: [
          {
            $match: {
              isAvailable: true,
              quantityAvailable: { $gt: 0 },
            },
          },
          { $count: "count" },
        ],
        districts: [{ $group: { _id: "$district" } }],
        categories: [{ $group: { _id: "$category" } }],
      },
    },
  ]);

  const [operatorStats] = await User.aggregate<{
    count: number;
  }>([
    { $match: { role: "operator", isVerified: true } },
    { $count: "count" },
  ]);

  res.status(200).json({
    success: true,
    data: {
      totalCrops: cropStats?.total[0]?.count ?? 0,
      availableCrops:
        cropStats?.available[0]?.count ?? 0,
      totalFarmers: operatorStats?.count ?? 0,
      totalDistricts: cropStats?.districts.length ?? 0,
      totalCategories: cropStats?.categories.length ?? 0,
    },
  });
};

export const getAdminStats = async (
  _req: Request,
  res: Response
): Promise<void> => {
  await expireOverdueBatches();

  const [
    userRoles,
    cropsByCategory,
    cropsByDistrict,
    ordersByStatus,
    revenueByMonth,
    topCrops,
    batchesByStatus,
    paymentsByStatus,
    cropTotals,
    orderTotals,
    paymentTotals,
  ] = await Promise.all([
    User.aggregate<{ _id: string; count: number }>([
      { $group: { _id: "$role", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    Product.aggregate<{
      _id: string;
      count: number;
      totalStock: number;
      avgPrice: number;
    }>([
      {
        $group: {
          _id: "$category",
          count: { $sum: 1 },
          totalStock: { $sum: "$quantityAvailable" },
          avgPrice: { $avg: "$pricePerUnit" },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Product.aggregate<{
      _id: string;
      count: number;
      totalStock: number;
    }>([
      {
        $group: {
          _id: "$district",
          count: { $sum: 1 },
          totalStock: { $sum: "$quantityAvailable" },
        },
      },
      { $sort: { count: -1 } },
      { $limit: 8 },
    ]),
    Order.aggregate<{
      _id: string;
      count: number;
      totalValue: number;
    }>([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          totalValue: { $sum: "$totalPrice" },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Order.aggregate<{
      _id: string;
      revenue: number;
      orders: number;
    }>([
      {
        $match: {
          $or: [
            {
              paymentStatus: {
                $in: ["paid", "refund_pending"],
              },
            },
            { status: "delivered" },
          ],
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m",
              date: "$createdAt",
            },
          },
          revenue: { $sum: "$totalPrice" },
          orders: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 12 },
    ]),
    Order.aggregate<{
      cropId: unknown;
      name: string;
      category: string;
      quantity: number;
      revenue: number;
    }>([
      {
        $group: {
          _id: "$product",
          quantity: { $sum: "$quantity" },
          revenue: { $sum: "$totalPrice" },
        },
      },
      {
        $lookup: {
          from: "crops",
          localField: "_id",
          foreignField: "_id",
          as: "crop",
        },
      },
      {
        $unwind: {
          path: "$crop",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $project: {
          _id: 0,
          cropId: "$_id",
          name: { $ifNull: ["$crop.name", "Unknown crop"] },
          category: {
            $ifNull: ["$crop.category", "other"],
          },
          quantity: 1,
          revenue: 1,
        },
      },
      { $sort: { revenue: -1 } },
      { $limit: 5 },
    ]),
    HarvestBatch.aggregate<{
      _id: string;
      count: number;
      remaining: number;
    }>([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          remaining: { $sum: "$quantityRemaining" },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Payment.aggregate<{
      _id: string;
      count: number;
      amount: number;
    }>([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          amount: { $sum: "$amount" },
        },
      },
      { $sort: { count: -1 } },
    ]),
    Product.aggregate<{
      _id: null;
      count: number;
      stock: number;
      active: number;
    }>([
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          stock: { $sum: "$quantityAvailable" },
          active: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$isAvailable", true] },
                    { $gt: ["$quantityAvailable", 0] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Order.aggregate<{
      _id: null;
      count: number;
      totalValue: number;
    }>([
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalValue: { $sum: "$totalPrice" },
        },
      },
    ]),
    Payment.aggregate<{
      _id: null;
      paidRevenue: number;
      refundPendingCount: number;
    }>([
      {
        $group: {
          _id: null,
          paidRevenue: {
            $sum: {
              $cond: [
                { $eq: ["$status", "paid"] },
                "$amount",
                0,
              ],
            },
          },
          refundPendingCount: {
            $sum: {
              $cond: [
                { $eq: ["$status", "refund_pending"] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
  ]);

  const roleCount = (role: string) =>
    userRoles.find((item) => item._id === role)?.count ?? 0;
  const orderStatusCount = (status: string) =>
    ordersByStatus.find((item) => item._id === status)
      ?.count ?? 0;

  res.status(200).json({
    success: true,
    data: {
      summary: {
        users: userRoles.reduce(
          (total, item) => total + item.count,
          0
        ),
        buyers: roleCount("user"),
        operators: roleCount("operator"),
        admins: roleCount("admin"),
        crops: cropTotals[0]?.count ?? 0,
        activeCrops: cropTotals[0]?.active ?? 0,
        totalStock: cropTotals[0]?.stock ?? 0,
        orders: orderTotals[0]?.count ?? 0,
        orderValue: orderTotals[0]?.totalValue ?? 0,
        pendingOrders: orderStatusCount("pending"),
        paidRevenue: paymentTotals[0]?.paidRevenue ?? 0,
        refundPendingCount:
          paymentTotals[0]?.refundPendingCount ?? 0,
      },
      usersByRole: userRoles.map((item) => ({
        role: item._id,
        count: item.count,
      })),
      cropsByCategory: cropsByCategory.map((item) => ({
        category: item._id,
        count: item.count,
        totalStock: item.totalStock,
        avgPrice: Math.round(item.avgPrice * 100) / 100,
      })),
      cropsByDistrict: cropsByDistrict.map((item) => ({
        district: item._id,
        count: item.count,
        totalStock: item.totalStock,
      })),
      ordersByStatus: ordersByStatus.map((item) => ({
        status: item._id,
        count: item.count,
        totalValue: item.totalValue,
      })),
      revenueByMonth: revenueByMonth.map((item) => ({
        month: item._id,
        revenue: item.revenue,
        orders: item.orders,
      })),
      topCrops,
      batchesByStatus: batchesByStatus.map((item) => ({
        status: item._id,
        count: item.count,
        remaining: item.remaining,
      })),
      paymentsByStatus: paymentsByStatus.map((item) => ({
        status: item._id,
        count: item.count,
        amount: item.amount,
      })),
    },
  });
};
