import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from '../Sidebar.tsx';

const authState = vi.hoisted(() => ({
  user: { fullName: 'Owner Admin', shopId: 'shop-123456' as string | null },
  role: 'owner' as string | null,
  signOut: vi.fn(),
}));

vi.mock('../../../context/AuthContext.tsx', () => ({
  useAuth: () => ({ ...authState }),
}));

vi.mock('../../../context/ThemeContext.tsx', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

function renderSidebar() {
  return render(
    <MemoryRouter>
      <Sidebar collapsed={false} onToggleCollapse={() => {}} />
    </MemoryRouter>,
  );
}

describe('Sidebar (shop layout)', () => {
  beforeEach(() => {
    authState.role = 'owner';
  });

  it('renders the shop navigation', () => {
    renderSidebar();
    expect(screen.getByText('Home')).toBeTruthy();
    expect(screen.getByText('Stock')).toBeTruthy();
    expect(screen.queryByText('Employees')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByText('Employees')).toBeTruthy();
    expect(screen.getByText('Settings')).toBeTruthy();
  });

  it('shows only POS and customer links to a cashier', () => {
    authState.role = 'cashier';
    renderSidebar();
    expect(screen.getByText('New Sale')).toBeTruthy();
    expect(screen.getByText('Sales')).toBeTruthy();
    expect(screen.getByText('Customers')).toBeTruthy();
    expect(screen.queryByText('Home')).toBeNull();
    expect(screen.queryByText('Stock')).toBeNull();
    expect(screen.queryByText('Suppliers')).toBeNull();
    expect(screen.queryByText('Reports')).toBeNull();
    expect(screen.queryByText('Employees')).toBeNull();
    expect(screen.queryByText('Settings')).toBeNull();
    expect(screen.queryByText('More')).toBeNull();
  });

  it('does not render a platform admin group for platform admins', () => {
    const { container } = renderSidebar();

    expect(screen.queryByText('PLATFORM ADMIN')).toBeNull();
    expect(screen.queryByText('Platform Overview')).toBeNull();
    expect(screen.queryByText('All Users')).toBeNull();
    expect(screen.queryByText('All Shops')).toBeNull();
    expect(container.querySelector('a[href="/admin"]')).toBeNull();
  });
});
