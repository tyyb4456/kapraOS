import { useParams } from 'react-router-dom';
import { KhataView } from '../../components/khata/KhataView.tsx';
import {
  getCustomer,
  getCustomerKhata,
  recordCustomerPayment,
} from '../../lib/api/customers.ts';

export function CustomerKhataPage() {
  const { id = '' } = useParams<{ id: string }>();
  return (
    <KhataView
      key={id}
      kind="customer"
      partyId={id}
      loadParty={getCustomer}
      loadEntries={getCustomerKhata}
      recordPayment={recordCustomerPayment}
    />
  );
}
