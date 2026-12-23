import { useState, useSyncExternalStore } from 'react';
import {
  AccountError,
  adoptAccount,
  getOwnerUsername,
  getSyncSnapshot,
  isSyncConfigured,
  logout,
  replacesUnsyncedStats,
  requestAccount,
  subscribeSync,
  type AccountResult,
  type SyncStatus,
} from '../sync/syncClient';
import { SlidingPillGroup } from './SlidingPill';

type AccountKind = 'register' | 'login';

const inputClass =
  'h-11 rounded-xl bg-[#052654] border border-white/25 px-3.5 text-sm font-medium text-white placeholder:text-blue-200/50 focus:outline-none focus:ring-2 focus:ring-amber-300';
const smallButtonClass =
  'h-8 px-3 rounded-lg bg-[#083875] hover:bg-[#0b4ca0] border border-white/15 text-xs font-semibold text-white transition-colors cursor-pointer shrink-0';

export function useAccountForm(initial: AccountKind) {
  const [kind, setKind] = useState<AccountKind>(initial);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unreachable, setUnreachable] = useState(false);

  const submit = async (displayName: string, onSuccess: (result: AccountResult) => void) => {
    if (busy) return;
    setUnreachable(false);
    const name = username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{3,24}$/.test(name)) {
      setError('Username: 3–24 letters, numbers, _ . or -');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (kind === 'register' && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    if (
      replacesUnsyncedStats(name) &&
      !window.confirm(
        `This device has stats from @${getOwnerUsername()} that are not backed up. Continuing as @${name} removes them.`,
      )
    ) {
      return;
    }
    setError('');
    setBusy(true);
    try {
      onSuccess(await requestAccount(kind, name, password, displayName));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setUnreachable(err instanceof AccountError && err.unreachable);
    } finally {
      setBusy(false);
    }
  };

  const switchKind = (next: AccountKind) => {
    setKind(next);
    setError('');
    setUnreachable(false);
  };

  return {
    kind, switchKind, username, setUsername, password, setPassword, confirm, setConfirm,
    busy, error, unreachable, submit,
  };
}

type AccountForm = ReturnType<typeof useAccountForm>;

function Tabs({ form }: { form: AccountForm }) {
  return (
    <SlidingPillGroup
      activeKey={form.kind}
      pillClassName="bg-amber-400 shadow-sm"
      className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#052654]"
      role="tablist"
      ariaLabel="Account"
    >
      {(['register', 'login'] as const).map((kind) => (
        <button
          key={kind}
          type="button"
          role="tab"
          aria-selected={form.kind === kind}
          data-testid={`account-tab-${kind}`}
          onClick={() => form.switchKind(kind)}
          className={`relative z-10 h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            form.kind === kind ? 'text-slate-950' : 'text-blue-100 hover:bg-white/10'
          }`}
        >
          {kind === 'register' ? 'New account' : 'Already have an account? Log in'}
        </button>
      ))}
    </SlidingPillGroup>
  );
}

function Inputs({ form, onPlayOffline }: { form: AccountForm; onPlayOffline?: () => void }) {
  const isRegister = form.kind === 'register';
  const fields = [
    { id: 'username', label: 'Username', value: form.username, set: form.setUsername, type: 'text', auto: 'username' },
    { id: 'password', label: 'Password', value: form.password, set: form.setPassword, type: 'password', auto: isRegister ? 'new-password' : 'current-password' },
    ...(isRegister
      ? [{ id: 'confirm', label: 'Confirm Password', value: form.confirm, set: form.setConfirm, type: 'password', auto: 'new-password' }]
      : []),
  ];
  return (
    <>
      {fields.map((field) => (
        <label key={field.id} className="flex flex-col gap-1 text-xs font-medium text-blue-100">
          {field.label}
          <input
            data-testid={`account-${field.id}-input`}
            type={field.type}
            value={field.value}
            onChange={(e) => field.set(e.target.value)}
            autoComplete={field.auto}
            autoCapitalize="none"
            spellCheck={false}
            className={inputClass}
          />
        </label>
      ))}
      {form.error && (
        <div className="text-xs font-medium text-rose-300" role="alert">
          {form.error}
        </div>
      )}
      {form.unreachable && isRegister && onPlayOffline && (
        <button type="button" onClick={onPlayOffline} className={smallButtonClass}>
          Play offline for now
        </button>
      )}
    </>
  );
}

export const AccountFields = { Tabs, Inputs };

const STATUS_LABELS: Record<SyncStatus, string> = {
  synced: 'Synced',
  syncing: 'Syncing…',
  offline: 'Offline — saved locally',
};

/** Player Profile: sync status and log out, or the offer to back up existing stats. */
export function AccountPanel({ displayName }: { displayName: string }) {
  const snapshot = useSyncExternalStore(subscribeSync, getSyncSnapshot);
  const [open, setOpen] = useState(false);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const form = useAccountForm(getOwnerUsername() ? 'login' : 'register');
  if (!isSyncConfigured()) return null;

  if (snapshot) {
    const [status, username] = snapshot.split('|') as [SyncStatus, string];
    return (
      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-blue-200/85">
        <span className="min-w-0 truncate" data-testid="sync-status">
          {confirmingLogout ? 'Log out? Stats stay on this device.' : `${STATUS_LABELS[status]} · @${username}`}
        </span>
        {confirmingLogout ? (
          <span className="flex gap-1.5">
            <button type="button" className={smallButtonClass} onClick={() => setConfirmingLogout(false)}>
              Stay
            </button>
            <button
              type="button"
              data-testid="logout-confirm"
              className={smallButtonClass}
              onClick={() => {
                setConfirmingLogout(false);
                setOpen(false);
                void logout();
              }}
            >
              Log out
            </button>
          </span>
        ) : (
          <button type="button" data-testid="logout-button" className={smallButtonClass} onClick={() => setConfirmingLogout(true)}>
            Log out
          </button>
        )}
      </div>
    );
  }

  const title = getOwnerUsername() ? 'Log in to resume backup' : 'Set password & back up existing stats';
  if (!open) {
    return (
      <button
        type="button"
        data-testid="backup-banner"
        onClick={() => setOpen(true)}
        className="rounded-xl bg-[#052654] border border-amber-400/50 px-3 py-2 text-xs text-amber-200 font-medium text-left cursor-pointer"
      >
        {title}
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-3 ui-panel-enter"
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit(displayName, (result) => void adoptAccount(result));
      }}
    >
      <Tabs form={form} />
      <Inputs form={form} />
      <div className="flex gap-1.5 justify-end">
        <button type="button" className={smallButtonClass} onClick={() => setOpen(false)}>
          Not now
        </button>
        <button type="submit" disabled={form.busy} className={smallButtonClass}>
          {form.busy ? 'Please wait…' : form.kind === 'register' ? 'Create & back up' : 'Log in'}
        </button>
      </div>
    </form>
  );
}
