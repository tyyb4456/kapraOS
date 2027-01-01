import { useState } from 'react';
import { Button, Dialog, Input, NumberInput } from '../ui/index.ts';

export interface PartyForm {
  name: string;
  phone: string;
  /** Customers only. */
  email: string;
  credit_limit: number;
  /** Suppliers only. */
  address: string;
  notes: string;
}

interface PartyDialogProps {
  kind: 'customer' | 'supplier';
  /** The saved record when editing, nothing when adding. */
  initial?: Partial<PartyForm>;
  onClose: () => void;
  onSave: (form: PartyForm) => Promise<void>;
}

/** Add or edit a customer or supplier. Mounted only while open. */
export function PartyDialog({ kind, initial, onClose, onSave }: PartyDialogProps) {
  const [form, setForm] = useState<PartyForm>({
    name: '',
    phone: '',
    email: '',
    credit_limit: 0,
    address: '',
    notes: '',
    ...initial,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (change: Partial<PartyForm>) => setForm((prev) => ({ ...prev, ...change }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!form.name.trim()) return setError(`Enter the ${kind}'s name.`);
    setSaving(true);
    setError(null);
    try {
      await onSave({ ...form, name: form.name.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not save the ${kind}.`);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${initial ? 'Edit' : 'Add'} ${kind}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="party-form" isLoading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id="party-form" onSubmit={save} className="space-y-4 px-1">
        {error && <p role="alert" className="text-sm font-medium text-rose-600">{error}</p>}
        <Input label="Name" autoFocus value={form.name} onChange={(e) => set({ name: e.target.value })} />
        <Input
          label="Phone"
          type="tel"
          placeholder="0300-1234567"
          value={form.phone}
          onChange={(e) => set({ phone: e.target.value })}
        />
        {kind === 'customer' ? (
          <>
            <NumberInput
              label="Khata limit (Rs, optional)"
              value={form.credit_limit}
              onChange={(credit_limit) => set({ credit_limit })}
              placeholder="No limit"
              helperText="You get a warning when khata goes above this."
            />
            <Input
              label="Email (optional)"
              type="email"
              value={form.email}
              onChange={(e) => set({ email: e.target.value })}
            />
          </>
        ) : (
          <>
            <Input
              label="Address (optional)"
              value={form.address}
              onChange={(e) => set({ address: e.target.value })}
            />
            <Input
              label="Notes (optional)"
              value={form.notes}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </>
        )}
      </form>
    </Dialog>
  );
}
