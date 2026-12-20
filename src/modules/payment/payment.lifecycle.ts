import { Order } from "../order/order.model";
import { Payment } from "./payment.model";

export async function requestPaymentRefundOnCancellation(
  orderId: string
): Promise<void> {
  const order = await Order.findById(orderId).lean();

  if (!order || order.paymentMethod !== "sslcommerz") {
    return;
  }

  if (order.paymentStatus === "paid") {
    await Order.updateOne(
      { _id: order._id, paymentStatus: "paid" },
      { $set: { paymentStatus: "refund_pending" } }
    );
    await Payment.updateOne(
      { order: order._id, status: "paid" },
      {
        $set: {
          status: "refund_pending",
          refundRequestedAt: new Date(),
        },
      }
    );
    return;
  }

  if (order.paymentStatus === "pending") {
    await Order.updateOne(
      { _id: order._id, paymentStatus: "pending" },
      { $set: { paymentStatus: "failed" } }
    );
    await Payment.updateOne(
      { order: order._id, status: "pending" },
      { $set: { status: "cancelled" } }
    );
  }
}
