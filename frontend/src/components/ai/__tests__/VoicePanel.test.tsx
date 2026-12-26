import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { VoiceConnectionEvents } from '../../../lib/voice/livekitVoice.ts';
import { VoicePanel } from '../VoicePanel.tsx';

const voice = vi.hoisted(() => ({
  connect: vi.fn(),
  sendDecisions: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock('../../../lib/api/voice.ts', () => ({
  getVoiceConfig: vi.fn().mockResolvedValue({ enabled: true, agent_name: 'kapraos-voice' }),
  requestVoiceToken: vi.fn().mockResolvedValue({
    server_url: 'wss://voice.test',
    participant_token: 'token',
    thread_id: 'voice-t1',
  }),
}));
vi.mock('../../../lib/api/ai.ts', () => ({ resumeAiChat: vi.fn() }));
vi.mock('../../../lib/voice/livekitVoice.ts', () => ({
  VoiceConnection: class {
    connect = voice.connect;
    sendDecisions = voice.sendDecisions;
    disconnect = voice.disconnect;
  },
}));

async function start() {
  render(<VoicePanel onAgentReply={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /talk with voice/i }));
  await waitFor(() => expect(voice.connect).toHaveBeenCalled());
  return voice.connect.mock.calls[0][2] as VoiceConnectionEvents;
}

describe('VoicePanel approvals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    voice.connect.mockResolvedValue(undefined);
    voice.sendDecisions.mockResolvedValue(undefined);
    voice.disconnect.mockResolvedValue(undefined);
  });

  it('shows what is being approved and sends only one approval', async () => {
    const events = await start();
    act(() =>
      events.onControlMessage({
        type: 'approval_pending',
        thread_id: 'voice-t1',
        actions: [{ name: 'record_expense', args: { amount: '3000' }, allowed_decisions: ['approve'] }],
      }),
    );
    expect(screen.getByText(/"amount": "3000"/)).toBeTruthy();

    const approve = screen.getByRole('button', { name: /approve/i });
    await act(async () => fireEvent.click(approve));
    await act(async () => fireEvent.click(approve));
    expect(voice.sendDecisions).toHaveBeenCalledTimes(1);

    act(() => events.onControlMessage({ type: 'reply_done', thread_id: 'voice-t1' }));
    expect(screen.queryByText(/needs approval/)).toBeNull();
  });

  it('leaves the room when the microphone is refused', async () => {
    voice.connect.mockRejectedValue(new Error('Permission denied'));
    await start();
    expect(await screen.findByText('Permission denied')).toBeTruthy();
    expect(voice.disconnect).toHaveBeenCalled();
  });
});
