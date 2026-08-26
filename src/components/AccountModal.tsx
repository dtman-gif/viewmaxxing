import React, { useState } from 'react';
import { AccountUser } from '../services/accountService';

type AuthMode = 'signin' | 'signup' | 'recovery';

interface AccountModalProps {
  user: AccountUser | null;
  syncStatus: string;
  recoveryCode: string | null;
  serviceError: string | null;
  onClose: () => void;
  onSignIn: (handle: string, password: string) => Promise<void>;
  onSignUp: (handle: string, password: string) => Promise<string | null>;
  onResetPassword: (handle: string, recoveryCode: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onDeleteAccount: (password: string) => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  user,
  syncStatus,
  recoveryCode,
  serviceError,
  onClose,
  onSignIn,
  onSignUp,
  onResetPassword,
  onSignOut,
  onDeleteAccount,
  onExportBackup,
  onImportBackup,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [recovery, setRecovery] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (mode === 'signin') {
        await onSignIn(handle, password);
        setPassword('');
        setMessage('Signed in. Your progress is syncing on this device.');
      } else if (mode === 'signup') {
        const code = await onSignUp(handle, password);
        setPassword('');
        setMode('signin');
        setMessage(code ? 'Account created. Save the recovery code shown below.' : 'Account created.');
      } else {
        await onResetPassword(handle, recovery, password);
        setPassword('');
        setRecovery('');
        setMode('signin');
        setMessage('Password reset and signed in.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The account action failed.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await onSignOut();
      setMessage('Signed out. Your account copy remains on the server.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async () => {
    if (!deletePassword) {
      setMessage('Enter your current password to delete the account.');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await onDeleteAccount(deletePassword);
      setDeletePassword('');
      setMessage('Account deleted.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not delete the account.');
    } finally {
      setBusy(false);
    }
  };

  const copyRecoveryCode = async () => {
    if (!recoveryCode) return;
    try {
      await navigator.clipboard.writeText(recoveryCode);
      setMessage('Recovery code copied. Store it somewhere safe.');
    } catch {
      setMessage('Copy was blocked. Select the recovery code and save it manually.');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in" onClick={event => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="account-title" className="w-full max-w-lg max-h-[92vh] overflow-y-auto glass-panel rounded-3xl border border-magenta/30 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-5 border-b border-border bg-panel/80">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-magenta font-mono font-bold">Private progress sync</p>
            <h2 id="account-title" className="text-xl font-display font-extrabold text-white mt-1">{user ? `@${user.handle}` : 'Your Viewmaxxing account'}</h2>
          </div>
          <button onClick={onClose} aria-label="Close account" className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition">✕</button>
        </div>

        <div className="p-6 space-y-5">
          {user ? (
            <>
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/20 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-white">Sync is {syncStatus.toLowerCase()}</span>
                  <span className="text-[10px] uppercase tracking-wider text-emerald-300 font-mono">Account active</span>
                </div>
                <p className="text-xs text-gray-400 mt-2">Watch history, watched episodes, hidden titles, and resume positions are tied to this account.</p>
              </div>

              {recoveryCode && (
                <div className="rounded-2xl border border-yellow-500/30 bg-yellow-950/20 p-4 space-y-2">
                  <p className="text-sm font-bold text-yellow-200">Save your recovery code</p>
                  <p className="text-xs text-yellow-100/70">It is shown once and is the only password-recovery method until email recovery is added.</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black/40 border border-yellow-500/20 text-yellow-100 font-mono text-xs break-all">{recoveryCode}</code>
                    <button onClick={copyRecoveryCode} className="px-3 py-2 rounded-xl text-xs font-bold text-yellow-100 border border-yellow-500/30 hover:bg-yellow-500/15 transition">Copy</button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button onClick={onExportBackup} className="px-4 py-3 rounded-xl text-xs font-bold text-white bg-magenta/15 border border-magenta/30 hover:bg-magenta/25 transition">Download backup</button>
                <label className="px-4 py-3 rounded-xl text-xs font-bold text-center text-white bg-white/[0.06] border border-white/10 hover:bg-white/10 transition cursor-pointer">
                  Import backup
                  <input type="file" accept="application/json,.json" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) void onImportBackup(file); event.currentTarget.value = ''; }} />
                </label>
              </div>

              <button disabled={busy} onClick={() => void signOut()} className="w-full px-4 py-3 rounded-xl text-xs font-bold text-gray-200 border border-white/10 hover:border-magenta/40 hover:text-white transition disabled:opacity-50">{busy ? 'Working…' : 'Sign out'}</button>

              <div className="pt-3 border-t border-white/[0.08] space-y-3">
                <p className="text-xs font-bold text-red-300">Delete account</p>
                <p className="text-[11px] text-gray-500">This permanently deletes the server copy and signs you out. Your downloaded backup is not deleted.</p>
                <div className="flex gap-2">
                  <input type="password" value={deletePassword} onChange={event => setDeletePassword(event.target.value)} placeholder="Current password" className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-black/30 border border-white/10 text-white text-xs focus:outline-none focus:border-red-400/60" />
                  <button disabled={busy} onClick={() => void deleteAccount()} className="px-3 py-2.5 rounded-xl text-xs font-bold text-red-200 border border-red-500/30 hover:bg-red-500/15 transition disabled:opacity-50">Delete</button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex p-1 rounded-xl bg-black/30 border border-white/[0.08]">
                <button onClick={() => { setMode('signin'); setMessage(null); }} className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${mode === 'signin' ? 'bg-magenta text-white' : 'text-gray-400 hover:text-white'}`}>Sign in</button>
                <button onClick={() => { setMode('signup'); setMessage(null); }} className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${mode === 'signup' ? 'bg-magenta text-white' : 'text-gray-400 hover:text-white'}`}>Create account</button>
              </div>

              <div className="rounded-2xl border border-cyan/20 bg-cyan-950/10 p-4">
                <p className="text-sm font-bold text-white">Guest mode still works</p>
                <p className="text-xs text-gray-400 mt-1">You can keep using the site without signing in. An account is only for syncing your progress between browsers and devices.</p>
              </div>

              <form onSubmit={submit} className="space-y-3">
                <label className="block text-xs font-bold text-gray-300">Handle<input required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]+" value={handle} onChange={event => setHandle(event.target.value)} placeholder="e.g. diggy" autoComplete="username" className="mt-1.5 w-full px-3.5 py-3 rounded-xl bg-black/30 border border-white/10 text-white placeholder-gray-600 text-sm focus:outline-none focus:border-magenta/60" /></label>
                {mode === 'recovery' && (
                  <label className="block text-xs font-bold text-gray-300">Recovery code<input required value={recovery} onChange={event => setRecovery(event.target.value)} placeholder="VM-XXXXXX-XXXXXX-XXXXXX-XXXXXX" className="mt-1.5 w-full px-3.5 py-3 rounded-xl bg-black/30 border border-white/10 text-white placeholder-gray-600 text-sm font-mono focus:outline-none focus:border-magenta/60" /></label>
                )}
                <label className="block text-xs font-bold text-gray-300">{mode === 'recovery' ? 'New password' : 'Password'}<input required minLength={8} maxLength={128} type="password" value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} className="mt-1.5 w-full px-3.5 py-3 rounded-xl bg-black/30 border border-white/10 text-white placeholder-gray-600 text-sm focus:outline-none focus:border-magenta/60" /></label>
                <button disabled={busy} type="submit" className="w-full px-4 py-3 rounded-xl text-sm font-extrabold text-white bg-gradient-to-r from-magenta to-purple-600 hover:shadow-lg hover:shadow-magenta/25 transition disabled:opacity-50">{busy ? 'Working…' : mode === 'signin' ? 'Sign in and sync' : mode === 'signup' ? 'Create account' : 'Reset password'}</button>
              </form>

              <button onClick={() => { setMode(mode === 'recovery' ? 'signin' : 'recovery'); setMessage(null); }} className="text-xs text-gray-400 hover:text-magenta transition">{mode === 'recovery' ? 'Back to sign in' : 'Forgot your password? Use a recovery code'}</button>
            </>
          )}

          {(message || serviceError) && <p role="status" className="text-xs text-gray-300 rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2.5">{message || serviceError}</p>}
          <p className="text-[10px] leading-relaxed text-gray-600">No watch history is required to browse. Account sync uses a secure session cookie and stores only the progress data needed to restore your experience.</p>
        </div>
      </div>
    </div>
  );
};
