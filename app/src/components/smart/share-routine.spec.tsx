import { ShareRoutineRoute } from '@/app/share-routine';
import { setRoutineShareTarget } from '@/components/smart/routine-share-target';
import { SessionBlueprint } from '@/models/blueprint-models';
import { parseProgramBlueprintFile } from '@/models/plan-file';
import type { FileExportService } from '@/services/file-export-service';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({
  params: {},
  exportBytes: vi.fn<FileExportService['exportBytes']>(),
}));

vi.mock('expo-router', () => ({
  Redirect: () => null,
  useLocalSearchParams: () => ui.params,
  useRouter: () => ({ back: () => {} }),
  useNavigation: () => ({ isFocused: () => true }),
}));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }));
vi.mock('@tolgee/react', () => ({ useTranslate: () => ({ t: (key: string) => key }) }));
vi.mock('react-native', () => ({
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  ScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children, testID }: PropsWithChildren<{ testID: string }>) => (
    <section data-testid={testID}>{children}</section>
  ),
}));
vi.mock('@/hooks/useAppTheme', () => ({ useAppTheme: () => ({ tokens: {} }), spacing: {} }));
vi.mock('@/components/smart/services-provider', () => ({
  useServices: () => ({ fileExportService: { exportBytes: ui.exportBytes }, logger: { error: vi.fn() } }),
}));
vi.mock('@/components/smart/program-list-item', () => ({ programSummary: () => '' }));
vi.mock('@/components/presentation/foundation/card', () => ({ Card: ({ children }: PropsWithChildren) => children }));
vi.mock('@/components/presentation/foundation/qr-code', () => ({ QrCode: () => null }));
vi.mock('@/components/presentation/foundation/sheet-header', () => ({ SheetHeader: () => null }));
vi.mock('@/components/presentation/foundation/toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children, accessibilityRole }: PropsWithChildren<{ accessibilityRole?: string }>) => (
    <span role={accessibilityRole}>{children}</span>
  ),
}));
vi.mock('@/components/presentation/foundation/action-button', () => ({
  ActionButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button onClick={onPress}>{label}</button>
  ),
}));

afterEach(cleanup);

it('shows a failed file send inside the share sheet and clears the error on retry', async () => {
  const href = setRoutineShareTarget({ kind: 'routine', routine: new SessionBlueprint('Leg day', [], '') });
  if (typeof href === 'string' || !href.params) throw new Error('Expected share route params');
  ui.params = href.params;
  ui.exportBytes.mockRejectedValueOnce(new Error('disk error')).mockResolvedValueOnce(undefined);

  const view = render(<ShareRoutineRoute />);
  const sheet = within(view.getByTestId('share-sheet'));
  const send = sheet.getByRole('button', { name: 'plan.share.file.send.button' });
  fireEvent.click(send);
  const alert = await sheet.findByRole('alert');
  expect(within(alert).getByText('plan.share.file.failed.message')).toBeTruthy();
  const [fileName, bytes, mimeType] = ui.exportBytes.mock.calls[0]!;
  expect(fileName).toBe('Leg_day.liftlogplan');
  expect(mimeType).toBe('application/json');
  expect(parseProgramBlueprintFile(bytes)).toMatchObject({ ok: true, blueprint: { name: 'Leg day' } });

  fireEvent.click(send);
  await waitFor(() => expect(sheet.queryByRole('alert')).toBeNull());
  expect(ui.exportBytes).toHaveBeenCalledTimes(2);
});
