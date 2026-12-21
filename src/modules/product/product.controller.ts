import type { Request, Response } from "express";
import {
  isProfilePhotoUploadConfigured,
  uploadProfilePhotoToHost,
} from "../user/profile-photo.service";
import { isValidObjectId } from "mongoose";

import type { IProduct } from "./product.interface";
import { Product } from "./product.model";
import { User } from "../user/user.model";
import { Order } from "../order/order.model";
import {
  createProductSchema,
  productListQuerySchema,
  updateProductSchema,
} from "./product.validation";

interface PopulatedOperator {
  _id: { toString(): string };
  name?: string;
  farmName?: string | null;
  district?: string | null;
  isVerified?: boolean | null;
  email?: string;
}

interface ProductSource extends Omit<IProduct, "operator"> {
  _id: { toString(): string };
  operator: PopulatedOperator | null;
}

const OPERATOR_FIELDS = "name farmName district isVerified";

export const uploadProductImage = async (
  req: Request,
  res: Response
): Promise<void> => {
  if (!isProfilePhotoUploadConfigured()) {
    res.status(503).json({
      success: false,
      message: "Image hosting is not configured",
    });
    return;
  }
  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({
      success: false,
      message: "Upload a JPEG, PNG or WebP image up to 3 MB",
    });
    return;
  }
  const result = await uploadProfilePhotoToHost(
    req.body,
    "krishihaat/crop-images"
  );
  if (!result.ok || !result.url) {
    res.status(result.invalid ? 400 : 502).json({
      success: false,
      message: result.error ?? "Image upload failed",
    });
    return;
  }
  res.status(201).json({ success: true, data: { url: result.url } });
};

function toPublicProduct(product: ProductSource) {
  const operator = product.operator;

  return {
    id: product._id.toString(),
    name: product.name,
    category: product.category,
    description: product.description,
    pricePerUnit: product.pricePerUnit,
    unit: product.unit,
    quantityAvailable: product.quantityAvailable,
    district: product.district,
    harvestDate: product.harvestDate ?? null,
    images: product.images ?? [],
    isAvailable: product.isAvailable,
    operator: operator
      ? {
          id: operator._id.toString(),
          name: operator.name ?? "",
          farmName: operator.farmName ?? null,
          district: operator.district ?? null,
          isVerified: operator.isVerified ?? false,
        }
      : null,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function validationMessage(
  issues: Array<{ message: string }>
): string {
  return issues[0]?.message ?? "Invalid request data";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function findPublicProduct(
  id: string,
  excludeAutomatedTests = false
) {
  const product = await Product.findById(id)
    .populate(
      "operator",
      excludeAutomatedTests ? `${OPERATOR_FIELDS} email` : OPERATOR_FIELDS
    )
    .lean();
  const operator = product?.operator as PopulatedOperator | null;

  if (
    excludeAutomatedTests &&
    operator?.email &&
    /^(?:phase\d+|main|profile)\.test\./i.test(operator.email)
  ) {
    return null;
  }

  return product;
}

export const listProducts = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = productListQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  const {
    district,
    category,
    available,
    search,
    sort,
    excludeAutomatedTests,
    page,
    limit,
  } = parsed.data;
  const filter: Record<string, unknown> = {};
  const andConditions: Record<string, unknown>[] = [];

  if (available === "true") {
    filter.isAvailable = true;
    filter.quantityAvailable = { $gt: 0 };
  } else if (available === "false") {
    andConditions.push({
      $or: [
        { isAvailable: false },
        { quantityAvailable: { $lte: 0 } },
      ],
    });
  }

  if (district) filter.district = district;
  if (category) filter.category = category;

  if (excludeAutomatedTests === "true") {
    const automatedOperators = await User.find({
      role: "operator",
      email: /^(?:phase\d+|main|profile)\.test\./i,
    }).distinct("_id");
    if (automatedOperators.length > 0) {
      filter.operator = { $nin: automatedOperators };
    }
  }

  if (search) {
    const regex = new RegExp(escapeRegExp(search), "i");
    andConditions.push({
      $or: [{ name: regex }, { description: regex }],
    });
  }

  if (andConditions.length > 0) {
    filter.$and = andConditions;
  }

  const sortOptions: Record<
    typeof sort,
    Record<string, 1 | -1>
  > = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    price_asc: { pricePerUnit: 1, createdAt: -1 },
    price_desc: { pricePerUnit: -1, createdAt: -1 },
    name_asc: { name: 1, createdAt: -1 },
    name_desc: { name: -1, createdAt: -1 },
  };

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate("operator", OPERATOR_FIELDS)
      .sort(sortOptions[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: {
      products: products.map((product) =>
        toPublicProduct(product as unknown as ProductSource)
      ),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
};

export const listMyProducts = async (
  req: Request,
  res: Response
): Promise<void> => {
  const products = await Product.find({
    operator: req.user?.id,
  })
    .populate("operator", OPERATOR_FIELDS)
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.status(200).json({
    success: true,
    data: {
      products: products.map((product) =>
        toPublicProduct(product as unknown as ProductSource)
      ),
    },
  });
};

export const getProductById = async (
  req: Request,
  res: Response
): Promise<void> => {
  const productId = String(req.params.id ?? "");

  if (!isValidObjectId(productId)) {
    res.status(400).json({
      success: false,
      message: "Invalid product id",
    });
    return;
  }

  const product = await findPublicProduct(
    productId,
    req.query.excludeAutomatedTests !== "false"
  );

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: toPublicProduct(
      product as unknown as ProductSource
    ),
  });
};

export const createProduct = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = createProductSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  if (!req.user) {
    res.status(401).json({
      success: false,
      message: "Authentication is required",
    });
    return;
  }

  const created = await Product.create({
    ...parsed.data,
    description: parsed.data.description ?? "",
    images: parsed.data.images ?? [],
    isAvailable: parsed.data.isAvailable ?? true,
    operator: req.user.id,
  });

  const product = await findPublicProduct(
    created._id.toString()
  );

  res.status(201).json({
    success: true,
    message: "Product created successfully",
    data: toPublicProduct(
      product as unknown as ProductSource
    ),
  });
};

export const updateProduct = async (
  req: Request,
  res: Response
): Promise<void> => {
  const parsed = updateProductSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: validationMessage(parsed.error.issues),
    });
    return;
  }

  const updates = parsed.data;

  if (Object.keys(updates).length === 0) {
    res.status(400).json({
      success: false,
      message: "At least one product field is required",
    });
    return;
  }

  const productId = String(req.params.id ?? "");

  if (!isValidObjectId(productId)) {
    res.status(400).json({
      success: false,
      message: "Invalid product id",
    });
    return;
  }

  const product = await Product.findById(productId);

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  if (product.operator.toString() !== req.user?.id) {
    res.status(403).json({
      success: false,
      message:
        "You can only manage your own products",
    });
    return;
  }

  if (updates.name !== undefined)
    product.name = updates.name;
  if (updates.category !== undefined)
    product.category = updates.category;
  if (updates.description !== undefined)
    product.description = updates.description;
  if (updates.pricePerUnit !== undefined)
    product.pricePerUnit = updates.pricePerUnit;
  if (updates.unit !== undefined)
    product.unit = updates.unit;
  if (updates.quantityAvailable !== undefined)
    product.quantityAvailable =
      updates.quantityAvailable;
  if (updates.district !== undefined)
    product.district = updates.district;
  if (updates.harvestDate !== undefined)
    product.harvestDate = updates.harvestDate;
  if (updates.images !== undefined)
    product.images = updates.images;
  if (updates.isAvailable !== undefined)
    product.isAvailable = updates.isAvailable;

  await product.save();

  const updated = await findPublicProduct(productId);

  res.status(200).json({
    success: true,
    message: "Product updated successfully",
    data: toPublicProduct(
      updated as unknown as ProductSource
    ),
  });
};

export const deleteProduct = async (
  req: Request,
  res: Response
): Promise<void> => {
  const productId = String(req.params.id ?? "");

  if (!isValidObjectId(productId)) {
    res.status(400).json({
      success: false,
      message: "Invalid product id",
    });
    return;
  }

  const product = await Product.findById(productId);

  if (!product) {
    res.status(404).json({
      success: false,
      message: "Product not found",
    });
    return;
  }

  if (product.operator.toString() !== req.user?.id) {
    res.status(403).json({
      success: false,
      message:
        "You can only manage your own products",
    });
    return;
  }

  const hasOrders = await Order.exists({
    product: product._id,
  });

  if (hasOrders) {
    res.status(409).json({
      success: false,
      message:
        "Cannot delete a product with existing orders; mark it unavailable instead",
    });
    return;
  }

  await product.deleteOne();

  res.status(200).json({
    success: true,
    message: "Product deleted successfully",
  });
};
