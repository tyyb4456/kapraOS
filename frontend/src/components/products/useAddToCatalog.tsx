import { useState } from 'react';
import { getCategories } from '../../lib/api/products.ts';
import type { Category, Product } from '../../types/index.ts';
import { AddCategoryDialog } from './AddCategoryDialog.tsx';
import { AddProductDialog } from './AddProductDialog.tsx';

interface Options {
  /** Ask how much is in the shop. Not for a purchase: that brings the stock. */
  askStock: boolean;
  onProduct: (product: Product, hasStock: boolean) => void;
  onError: (message: string) => void;
}

/**
 * Add a product or category without leaving a bill. Render `dialogs` OUTSIDE
 * the bill's <form>: a form inside it would also save the bill.
 */
export function useAddToCatalog({ askStock, onProduct, onError }: Options) {
  const [open, setOpen] = useState<'product' | 'category' | null>(null);
  const [name, setName] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [lastCategory, setLastCategory] = useState<string>();

  const show = async (dialog: 'product' | 'category', productName = '') => {
    try {
      setCategories(await getCategories());
      setName(productName);
      setOpen(dialog);
    } catch {
      onError('Could not load categories. Check the internet and try again.');
    }
  };

  const dialogs = (
    <>
      {open === 'product' && (
        <AddProductDialog
          categories={categories}
          initialName={name}
          initialCategoryId={lastCategory}
          askStock={askStock}
          onClose={() => setOpen(null)}
          onCreated={onProduct}
        />
      )}
      {open === 'category' && (
        <AddCategoryDialog
          categories={categories}
          onClose={() => setOpen(null)}
          onCreated={(category) => setLastCategory(category.id)}
        />
      )}
    </>
  );

  return {
    dialogs,
    addProduct: (productName?: string) => void show('product', productName),
    addCategory: () => void show('category'),
  };
}
