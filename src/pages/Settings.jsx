import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { useThemeStore } from '../store/useThemeStore';
import { useAuthStore } from '../store/useAuthStore';
import { useNotificationStore } from '../store/useNotificationStore';
import { supabase } from '../lib/supabase';
import {
  getLocalMonthKey,
  formatMonthLabel,
  getAvailableAmount,
} from '../lib/calculations';
import { formatINR } from '../lib/utils';
import MonthSetupModal from '../components/MonthSetupModal';
import {
  Sparkles,
  User,
  Wallet,
  Sliders,
  LogOut,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  KeyRound,
} from 'lucide-react';

export default function Settings() {
  const { theme, toggleTheme } = useThemeStore();
  const { user } = useAuthStore();
  const { addToast } = useNotificationStore();

  const currentMonthKey = getLocalMonthKey();

  // Monthly allocation state (backed by Supabase monthly_allocations)
  const [allocations, setAllocations] = useState([]);
  const [isMonthModalOpen, setIsMonthModalOpen] = useState(false);

  // Profile state
  const [nameInput, setNameInput] = useState(user?.user_metadata?.full_name || '');
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [prevUserId, setPrevUserId] = useState(null);

  // Password update state (Supabase Auth reauthentication-aware flow)
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [reauthNonce, setReauthNonce] = useState('');
  const [needsReauth, setNeedsReauth] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState({ type: '', message: '' });

  if (user && user.id !== prevUserId) {
    setPrevUserId(user.id);
    if (user.user_metadata?.full_name) {
      setNameInput(user.user_metadata.full_name);
    }
  }

  const fetchAllocations = useCallback(async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('monthly_allocations')
        .select('*')
        .eq('user_id', user.id);

      if (!error && data) {
        setAllocations(data);
      }
    } catch (err) {
      console.error('Error fetching allocations:', err);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      Promise.resolve().then(() => fetchAllocations());
    }
  }, [user, fetchAllocations]);

  const currentAllocation = allocations.find((a) => a.month === currentMonthKey) || null;
  const availableAmount = getAvailableAmount(currentAllocation);

  const handleSaveProfile = async () => {
    if (!nameInput.trim()) {
      addToast('Display name cannot be empty.', 'warning');
      return;
    }

    setIsUpdatingProfile(true);
    try {
      const { error } = await supabase.auth.updateUser({
        data: {
          full_name: nameInput.trim(),
        },
      });

      if (error) {
        addToast(error.message, 'error');
      } else {
        addToast('Profile details updated successfully!', 'success');
      }
    } catch (err) {
      console.error('Profile update error:', err);
      addToast('An unexpected error occurred.', 'error');
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  const handleRequestReauth = async () => {
    setPasswordStatus({ type: '', message: '' });
    setIsUpdatingPassword(true);
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr || !sessionData?.session) {
        const msg = 'Your session has expired. Please sign in again to change your password.';
        setPasswordStatus({ type: 'error', message: msg });
        addToast(msg, 'error');
        return;
      }

      const { error } = await supabase.auth.reauthenticate();
      if (error) {
        setPasswordStatus({ type: 'error', message: error.message });
        addToast(error.message, 'error');
      } else {
        setNeedsReauth(true);
        const msg = 'A verification code has been sent to your email. Enter it below to confirm your password change.';
        setPasswordStatus({ type: 'info', message: msg });
        addToast('Verification code sent to your email.', 'info');
      }
    } catch (err) {
      console.error('Reauthentication error:', err);
      setPasswordStatus({ type: 'error', message: 'Failed to request verification code.' });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordStatus({ type: '', message: '' });

    if (newPassword.length < 8) {
      setPasswordStatus({ type: 'error', message: 'New password must be at least 8 characters long.' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordStatus({ type: 'error', message: 'New password and confirmation do not match.' });
      return;
    }

    if (needsReauth && !reauthNonce.trim()) {
      setPasswordStatus({ type: 'error', message: 'Please enter the verification code sent to your email.' });
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr || !sessionData?.session) {
        const msg = 'Your session is no longer active. Please sign in again.';
        setPasswordStatus({ type: 'error', message: msg });
        addToast(msg, 'error');
        return;
      }

      const payload = needsReauth
        ? { password: newPassword, nonce: reauthNonce.trim() }
        : { password: newPassword };

      const { error } = await supabase.auth.updateUser(payload);

      if (error) {
        const lowerMsg = (error.message || '').toLowerCase();
        const requiresReauth =
          error.code === 'reauthentication_needed' ||
          lowerMsg.includes('reauthentication') ||
          lowerMsg.includes('nonce');

        if (requiresReauth && !needsReauth) {
          const { error: reauthErr } = await supabase.auth.reauthenticate();
          if (reauthErr) {
            setPasswordStatus({ type: 'error', message: reauthErr.message });
            addToast(reauthErr.message, 'error');
          } else {
            setNeedsReauth(true);
            const msg = 'For your security, Supabase requires email verification. Enter the code sent to your email and submit again.';
            setPasswordStatus({ type: 'info', message: msg });
            addToast('Verification code sent to your email.', 'info');
          }
          return;
        }

        setPasswordStatus({ type: 'error', message: error.message });
        addToast(error.message, 'error');
        return;
      }

      setNewPassword('');
      setConfirmPassword('');
      setReauthNonce('');
      setNeedsReauth(false);
      setPasswordStatus({ type: 'success', message: 'Password updated successfully!' });
      addToast('Password updated successfully!', 'success');
    } catch (err) {
      console.error('Password update error:', err);
      setPasswordStatus({ type: 'error', message: 'An unexpected error occurred while updating password.' });
      addToast('Failed to update password.', 'error');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto pb-8">
      <MonthSetupModal
        isOpen={isMonthModalOpen}
        onClose={() => setIsMonthModalOpen(false)}
        targetMonth={currentMonthKey}
        currentAllocation={currentAllocation}
        allAllocations={allocations}
        onSaved={() => fetchAllocations()}
      />

      {/* Title Header */}
      <div className="pb-1.5 border-b border-border/25">
        <div className="flex items-center gap-2 mb-1">
          <Sparkles className="w-5 h-5 text-primary" />
          <motion.h1
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="text-3xl font-extrabold tracking-tight text-gradient"
          >
            Settings
          </motion.h1>
        </div>
        <p className="text-muted-foreground font-semibold text-xs md:text-sm">
          Customize your preferences, monthly allocation, and account security.
        </p>
      </div>

      {/* Grid of Sections */}
      <div className="space-y-4.5 mt-3">
        {/* Appearance Settings */}
        <div className="glass-card rounded-2xl p-5 md:p-6">
          <div className="flex items-center gap-2.5 mb-3.5 border-b border-border/20 pb-2.5">
            <div className="p-1.5 bg-primary/10 rounded-lg text-primary">
              <Sliders className="w-3.5 h-3.5" />
            </div>
            <h3 className="text-base font-bold text-foreground">Appearance Preference</h3>
          </div>

          <div className="flex items-center justify-between py-1">
            <div>
              <h4 className="font-extrabold text-xs text-foreground">Dark mode theme</h4>
              <p className="text-[11px] text-muted-foreground font-semibold mt-0.5">
                Toggle between dark mode and crisp light theme.
              </p>
            </div>
            <button
              onClick={toggleTheme}
              aria-label="Toggle dark mode"
              className={`w-12 h-6 flex items-center rounded-full p-0.5 transition-all duration-300 shadow-inner cursor-pointer ${
                theme === 'dark' ? 'bg-primary' : 'bg-muted-foreground/35'
              }`}
            >
              <motion.div
                layout
                className="w-5 h-5 bg-white rounded-full shadow-md border border-border/10"
                initial={false}
                animate={{ x: theme === 'dark' ? 24 : 0 }}
                transition={{ type: 'spring', stiffness: 450, damping: 30 }}
              />
            </button>
          </div>
        </div>

        {/* Monthly Allocation & Spending Limit */}
        <div className="glass-card rounded-2xl p-5 md:p-6">
          <div className="flex items-center gap-2.5 mb-3.5 border-b border-border/20 pb-2.5">
            <div className="p-1.5 bg-primary/10 rounded-lg text-primary">
              <Wallet className="w-3.5 h-3.5" />
            </div>
            <h3 className="text-base font-bold text-foreground">
              Monthly Allocation ({formatMonthLabel(currentMonthKey)})
            </h3>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Available Amount</p>
                <p className="text-base font-extrabold text-foreground mt-0.5">
                  {currentAllocation ? formatINR(availableAmount) : 'Not Set'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Overall Spending Limit</p>
                <p className="text-base font-extrabold text-foreground mt-0.5">
                  {currentAllocation?.overall_limit !== null && currentAllocation?.overall_limit !== undefined
                    ? formatINR(currentAllocation.overall_limit)
                    : 'Not Set'}
                </p>
              </div>
            </div>

            <button
              onClick={() => setIsMonthModalOpen(true)}
              className="bg-primary text-primary-foreground px-5 py-2.5 rounded-xl font-bold text-xs shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all cursor-pointer self-start sm:self-auto"
            >
              {currentAllocation ? 'Adjust Amount / Limit' : 'Set Up Current Month'}
            </button>
          </div>
        </div>

        {/* Account Profile & Change Password */}
        <div className="glass-card rounded-2xl p-5 md:p-6 space-y-6">
          <div>
            <div className="flex items-center gap-2.5 mb-3.5 border-b border-border/20 pb-2.5">
              <div className="p-1.5 bg-primary/10 rounded-lg text-primary">
                <User className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-base font-bold text-foreground">Account Profile Details</h3>
            </div>

            <div className="space-y-3">
              <div className="grid gap-1.5">
                <label htmlFor="display-name" className="text-[10px] font-bold text-muted-foreground/90 uppercase tracking-wider">
                  Display Name
                </label>
                <input
                  id="display-name"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="bg-background border border-border/80 rounded-xl px-4 py-2 w-full max-w-md focus:outline-none focus:ring-2 focus:ring-primary/45 transition-all text-foreground font-semibold text-xs"
                />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="email-address" className="text-[10px] font-bold text-muted-foreground/90 uppercase tracking-wider">
                  Email Address
                </label>
                <input
                  id="email-address"
                  type="email"
                  value={user?.email || ''}
                  disabled
                  className="bg-muted/30 border border-border/50 rounded-xl px-4 py-2 w-full max-w-md opacity-60 cursor-not-allowed text-muted-foreground font-semibold text-xs"
                />
              </div>
              <button
                onClick={handleSaveProfile}
                disabled={isUpdatingProfile}
                className="bg-muted text-foreground border border-border/40 hover:bg-muted/80 px-5 py-2 rounded-xl font-bold text-xs cursor-pointer shadow-sm w-fit mt-1 disabled:opacity-50"
              >
                {isUpdatingProfile ? 'Saving...' : 'Save Profile Details'}
              </button>
            </div>
          </div>

          {/* Change Password Section below Email Address */}
          <div className="pt-5 border-t border-border/20">
            <div className="flex items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-primary/10 rounded-lg text-primary">
                  <Lock className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-foreground">Change Password</h4>
                  <p className="text-[11px] text-muted-foreground font-medium">
                    Update your account password securely via Supabase Auth.
                  </p>
                </div>
              </div>

              {!needsReauth && (
                <button
                  type="button"
                  onClick={handleRequestReauth}
                  disabled={isUpdatingPassword}
                  className="text-[11px] font-bold text-primary hover:underline cursor-pointer flex items-center gap-1 disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Verify via Email Code
                </button>
              )}
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3 max-w-md">
              <div className="grid gap-1.5">
                <label htmlFor="new-password" className="text-[10px] font-bold text-muted-foreground/90 uppercase tracking-wider">
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={8}
                    required
                    placeholder="Minimum 8 characters"
                    className="bg-background border border-border/80 rounded-xl pl-4 pr-10 py-2 w-full focus:outline-none focus:ring-2 focus:ring-primary/45 transition-all text-foreground font-semibold text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    aria-label="Toggle new password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid gap-1.5">
                <label htmlFor="confirm-password" className="text-[10px] font-bold text-muted-foreground/90 uppercase tracking-wider">
                  Confirm New Password
                </label>
                <input
                  id="confirm-password"
                  type={showNewPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={8}
                  required
                  placeholder="Re-enter new password"
                  className="bg-background border border-border/80 rounded-xl px-4 py-2 w-full focus:outline-none focus:ring-2 focus:ring-primary/45 transition-all text-foreground font-semibold text-xs"
                />
              </div>

              {needsReauth && (
                <div className="grid gap-1.5">
                  <label htmlFor="reauth-nonce" className="text-[10px] font-bold text-primary uppercase tracking-wider">
                    Email Verification Code
                  </label>
                  <input
                    id="reauth-nonce"
                    type="text"
                    value={reauthNonce}
                    onChange={(e) => setReauthNonce(e.target.value)}
                    required
                    placeholder="Enter code from your email"
                    className="bg-background border border-primary/50 rounded-xl px-4 py-2 w-full focus:outline-none focus:ring-2 focus:ring-primary/45 transition-all text-foreground font-semibold text-xs"
                  />
                </div>
              )}

              {passwordStatus.message && (
                <p
                  className={`text-xs font-bold ${
                    passwordStatus.type === 'error'
                      ? 'text-danger'
                      : passwordStatus.type === 'success'
                        ? 'text-emerald-500'
                        : 'text-primary'
                  }`}
                >
                  {passwordStatus.message}
                </p>
              )}

              <button
                type="submit"
                disabled={isUpdatingPassword}
                className="bg-primary text-primary-foreground px-5 py-2.5 rounded-xl font-bold text-xs shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                {isUpdatingPassword ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          </div>
        </div>

        {/* Mobile User Badge Section */}
        <div className="md:hidden mt-6 pt-5 border-t border-border/20">
          <span className="block text-[10px] font-bold text-muted-foreground/90 uppercase tracking-wider mb-3">
            Session Profile
          </span>
          <div className="flex items-center justify-between gap-3 bg-muted/20 border border-border/40 p-3 rounded-2xl">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-cyan-400 via-indigo-400 to-pink-500 flex items-center justify-center text-white font-black text-lg select-none shrink-0">
                {(user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-foreground truncate">
                  {user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'}
                </p>
                <p className="text-[10px] text-muted-foreground font-medium truncate">{user?.email || ''}</p>
              </div>
            </div>
            <button
              onClick={async (e) => {
                e.stopPropagation();
                try {
                  await supabase.auth.signOut();
                } catch (err) {
                  console.error('Error signing out:', err);
                }
              }}
              title="Sign Out"
              className="p-2.5 hover:bg-danger/10 text-muted-foreground hover:text-danger rounded-xl transition-all cursor-pointer shrink-0"
            >
              <LogOut className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
