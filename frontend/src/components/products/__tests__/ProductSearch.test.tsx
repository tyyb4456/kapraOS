import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ProductSearch } from '../ProductSearch.tsx';
import type { VariantWithProduct } from '../variants.ts';

const variant = (name: string, category: string) =>
  ({ id: name, sku: name, unit: 'meter', product_name: name, category_id: category, category_name: category }) as VariantWithProduct;

it('shows one category at a time, but searches all of them', () => {
  const variants = [variant('Black Lawn', 'Lawn'), variant('Grey Shawl', 'Wool')];
  render(<ProductSearch variants={variants} onPick={vi.fn()} price={() => 100} />);
  fireEvent.click(screen.getByRole('button', { name: 'Wool' }));
  expect(screen.getByText('Grey Shawl')).toBeTruthy();
  expect(screen.queryByText('Black Lawn')).toBeNull();
  fireEvent.change(screen.getByLabelText('Search product'), { target: { value: 'black' } });
  expect(screen.getByText('Black Lawn')).toBeTruthy();
});
