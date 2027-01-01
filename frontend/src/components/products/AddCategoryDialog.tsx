import { useState } from 'react';
import { Button, Dialog, Input } from '../ui/index.ts';
import { createCategory } from '../../lib/api/products.ts';
import type { Category } from '../../types/index.ts';

interface AddCategoryDialogProps {
  categories: Category[];
  onClose: () => void;
  onCreated: (category: Category) => void;
}

/** Mounted only while open, so it always starts empty. */
export function AddCategoryDialog({ categories, onClose, onCreated }: AddCategoryDialogProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const wanted = name.trim();
    if (!wanted) return setError('Enter the category name.');
    if (categories.some((c) => c.name.toLowerCase() === wanted.toLowerCase())) {
      return setError('You already have this category.');
    }
    setSaving(true);
    setError(null);
    try {
      onCreated(await createCategory({ name: wanted }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the category.');
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Add category"
      maxWidth="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="add-category" isLoading={saving}>
            Save category
          </Button>
        </>
      }
    >
      <form id="add-category" onSubmit={save} className="space-y-4 px-1">
        {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
        <Input
          label="Category name"
          placeholder="e.g. Lawn, Khaddar, Wash & Wear"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </form>
    </Dialog>
  );
}
