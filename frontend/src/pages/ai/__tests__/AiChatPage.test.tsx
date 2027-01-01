import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AiChatPage } from '../AiChatPage.tsx';

const api = vi.hoisted(() => ({
  getAiChat: vi.fn(),
  sendAiChat: vi.fn(),
  resumeAiChat: vi.fn(),
}));

vi.mock('../../../lib/api/ai.ts', () => api);
vi.mock('../../../components/ai/VoicePanel.tsx', () => ({ VoicePanel: () => null }));

const renderPage = () =>
  render(
    <MemoryRouter>
      <AiChatPage />
    </MemoryRouter>,
  );

describe('AiChatPage saved conversations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('restores messages and a pending approval after a refresh', async () => {
    localStorage.setItem('kapraos-ai-chat-thread', 'thread-1');
    api.getAiChat.mockResolvedValue({
      status: 'paused',
      thread_id: 'thread-1',
      messages: [{ role: 'user', text: '3000 bijli ka bill' }],
      interrupts: [
        { name: 'record_expense', args: { amount: '3000' }, allowed_decisions: ['approve', 'reject'] },
      ],
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('3000 bijli ka bill')).toBeTruthy());
    expect(api.getAiChat).toHaveBeenCalledWith('thread-1');
    expect(screen.getByText('record expense')).toBeTruthy();
    expect(screen.getByRole('button', { name: /approve/i })).toBeTruthy();
  });

  it('does not call the API when there is no saved conversation', () => {
    renderPage();
    expect(api.getAiChat).not.toHaveBeenCalled();
    expect(screen.getByText(/Assalam-o-Alaikum/)).toBeTruthy();
  });
});
