import type { Product, ProductVariant } from '../../types/index.ts';

export interface VariantWithProduct extends ProductVariant {
  product_name: string;
  category_id?: string | null;
  category_name?: string;
}

/** Every sellable item of the catalog as one flat list. */
export function flattenVariants(products: Product[]): VariantWithProduct[] {
  return products.flatMap((product) =>
    (product.variants ?? [])
      .filter((variant) => variant.is_active !== false)
      .map((variant) => ({
        ...variant,
        product_name: product.name || 'Unnamed product',
        category_id: product.category_id,
        category_name: product.category?.name,
        unit: variant.unit || product.unit || 'meters',
      })),
  );
}

export function searchVariants(variants: VariantWithProduct[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return variants.filter((variant) => {
    const text = `${variant.product_name} ${variant.sku} ${variant.barcode ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
