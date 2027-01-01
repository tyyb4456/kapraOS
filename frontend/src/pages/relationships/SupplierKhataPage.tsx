import { useParams } from 'react-router-dom';
import { KhataView } from '../../components/khata/KhataView.tsx';
import {
  getSupplier,
  getSupplierKhata,
  recordSupplierPayment,
} from '../../lib/api/suppliers.ts';

export function SupplierKhataPage() {
  const { id = '' } = useParams<{ id: string }>();
  return (
    <KhataView
      key={id}
      kind="supplier"
      partyId={id}
      loadParty={getSupplier}
      loadEntries={getSupplierKhata}
      recordPayment={recordSupplierPayment}
    />
  );
}
