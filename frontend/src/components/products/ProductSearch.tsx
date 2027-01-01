import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { Input } from '../ui/index.ts';
import { formatCurrency } from '../../lib/formatters.ts';
import { searchVariants, type VariantWithProduct } from './variants.ts';

interface ProductSearchProps {
  variants: VariantWithProduct[];
  loading?: boolean;
  onPick: (variant: VariantWithProduct) => void;
  /** Which price to show beside each product. */
  price: (variant: VariantWithProduct) => number;
  /** Something is already on the bill: on phones, suggest products only while searching. */
  hasItems?: boolean;
}

/** Search box with tappable products. A barcode scanner's Enter adds the item. */
export function ProductSearch({ variants, loading = false, onPick, price, hasItems = false }: ProductSearchProps) {
  const [query, setQuery] = useState('');
  const term = query.trim();
  const matches = searchVariants(variants, term);
  const shown = matches.slice(0, term ? 12 : 6);

  const whenIdle = hasItems && !term ? 'max-lg:hidden' : '';

  const pick = (variant: VariantWithProduct) => {
    onPick(variant);
    setQuery('');
  };

  const handleEnter = () => {
    if (!term) return;
    const code = term.toLowerCase();
    const exact = variants.find(
      (v) => v.barcode?.toLowerCase() === code || v.sku.toLowerCase() === code,
    );
    const match = exact ?? (matches.length === 1 ? matches[0] : undefined);
    if (match) pick(match);
  };

  return (
    <div className="space-y-3">
      <Input
        type="search"
        aria-label="Search product"
        placeholder="Search product or scan barcode"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault(); // never submit the bill from the search box
          handleEnter();
        }}
        leftIcon={<Search className="w-4 h-4" />}
      />
      {shown.length === 0 ? (
        <p className="py-3 text-center text-sm text-zinc-500">
          {loading ? 'Loading products...' : term ? 'No product found' : 'No products added yet'}
        </p>
      ) : (
        <div className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 ${whenIdle}`}>
          {shown.map((variant) => (
            <button
              key={variant.id}
              type="button"
              onClick={() => pick(variant)}
              className="flex items-center gap-3 min-h-14 px-3 py-2 text-left rounded-xl border border-[var(--clay-border)] hover:border-[var(--accent)] hover:bg-[var(--clay-surface-soft)] transition-colors cursor-pointer"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100 break-words">
                  {variant.product_name}
                </span>
                <span className="block text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {formatCurrency(price(variant))} / {variant.unit} · {variant.sku}
                </span>
              </span>
              <Plus className="w-5 h-5 shrink-0 text-[var(--accent-ink)]" />
            </button>
          ))}
        </div>
      )}
      {matches.length > shown.length && (
        <p className={`text-xs text-zinc-500 dark:text-zinc-400 ${whenIdle}`}>
          {matches.length - shown.length} more. Type a name to find them.
        </p>
      )}
    </div>
  );
}
