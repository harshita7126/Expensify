import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Wallet, ArrowRightLeft, ShieldCheck, PlusCircle, Sparkles, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useNotificationStore } from '../store/useNotificationStore';
import { formatINR } from '../lib/utils';
import {
  formatMonthLabel,
  getAvailableAmount,
  calculateExpensesForMonthKey,
} from '../lib/calculations';

export default function MonthSetupModal({
  isOpen,
  onClose,
  targetMonth,
  currentAllocation,
  allAllocations = [],
  expenses = [],
  onSaved,
}) {
  const { addToast, addNotification } = useNotificationStore();

  const isExisting = Boolean(currentAllocation);

  const [rolloverMode, setRolloverMode] = useState('carry'); // 'carry' | 'fresh'
  const [adjustMode, setAdjustMode] = useState('add'); // 'add' | 'set'
  const [amountInput, setAmountInput] = useState('');
  const [overallLimitInput, setOverallLimitInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [prevOpen, setPrevOpen] = useState(false);
  const [prevMonth, setPrevMonth] = useState('');
  const [prevAllocId, setPrevAllocId] = useState(null);

  const currentAllocId = currentAllocation?.id || null;

  // Reset form state when modal opens or target month/allocation changes
  if (isOpen !== prevOpen || targetMonth !== prevMonth || currentAllocId !== prevAllocId) {
    setPrevOpen(isOpen);
    setPrevMonth(targetMonth);
    setPrevAllocId(currentAllocId);
    setErrorMsg('');

    if (currentAllocation) {
      setAdjustMode('add');
      setAmountInput('');
      setOverallLimitInput(
        currentAllocation.overall_limit !== null && currentAllocation.overall_limit !== undefined
          ? String(currentAllocation.overall_limit)
          : ''
      );
    } else {
      setRolloverMode('carry');
      setAmountInput('');
      setOverallLimitInput('');
    }
  }

  // Find most recent prior allocation for rollover preview
  const prevSummary = useMemo(() => {
    const prior = allAllocations
      .filter((a) => a.month < targetMonth)
      .sort((a, b) => b.month.localeCompare(a.month))[0];

    if (!prior) return null;

    const prevAvailable = getAvailableAmount(prior);
    const prevExpenses = calculateExpensesForMonthKey(expenses, prior.month);
    const prevRemaining = prevAvailable - prevExpenses;
    const carryForwardAmount = Math.max(prevRemaining, 0);

    return {
      month: prior.month,
      label: formatMonthLabel(prior.month),
      available: prevAvailable,
      expenses: prevExpenses,
      remaining: prevRemaining,
      carryForwardAmount,
    };
  }, [allAllocations, targetMonth, expenses]);

  const currentMonthExpenses = useMemo(
    () => calculateExpensesForMonthKey(expenses, targetMonth),
    [expenses, targetMonth]
  );

  const parsedAmount = parseFloat(amountInput);
  const safeAmount = !isNaN(parsedAmount) && parsedAmount >= 0 ? parsedAmount : 0;

  const parsedLimit = overallLimitInput.trim() === '' ? null : parseFloat(overallLimitInput);
  const hasValidLimit = parsedLimit === null || (!isNaN(parsedLimit) && parsedLimit >= 0);

  const previewStats = useMemo(() => {
    if (isExisting) {
      const existingBase = Number(currentAllocation.base_amount || 0);
      const existingCarried = Number(currentAllocation.carried_forward_amount || 0);
      const nextBase = adjustMode === 'add' ? existingBase + safeAmount : safeAmount;
      const nextAvailable = nextBase + existingCarried;
      const nextRemaining = nextAvailable - currentMonthExpenses;
      const nextBudgetRemaining =
        parsedLimit !== null && !isNaN(parsedLimit) ? parsedLimit - currentMonthExpenses : null;

      return {
        base: nextBase,
        carried: existingCarried,
        available: nextAvailable,
        remaining: nextRemaining,
        budgetRemaining: nextBudgetRemaining,
      };
    }

    const carried =
      rolloverMode === 'carry' && prevSummary ? prevSummary.carryForwardAmount : 0;
    const nextAvailable = safeAmount + carried;
    const nextRemaining = nextAvailable - currentMonthExpenses;
    const nextBudgetRemaining =
      parsedLimit !== null && !isNaN(parsedLimit) ? parsedLimit - currentMonthExpenses : null;

    return {
      base: safeAmount,
      carried,
      available: nextAvailable,
      remaining: nextRemaining,
      budgetRemaining: nextBudgetRemaining,
    };
  }, [
    isExisting,
    currentAllocation,
    adjustMode,
    safeAmount,
    currentMonthExpenses,
    parsedLimit,
    rolloverMode,
    prevSummary,
  ]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (amountInput.trim() !== '' && (isNaN(parsedAmount) || parsedAmount < 0)) {
      setErrorMsg('Amount cannot be negative.');
      return;
    }

    if (!hasValidLimit) {
      setErrorMsg('Overall spending limit must be a valid non-negative number.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (isExisting) {
        const addVal = adjustMode === 'add' && amountInput.trim() !== '' ? safeAmount : null;
        const setVal =
          adjustMode === 'set'
            ? amountInput.trim() !== ''
              ? safeAmount
              : Number(currentAllocation.base_amount || 0)
            : null;

        const { error } = await supabase.rpc('adjust_monthly_allocation', {
          p_month: targetMonth,
          p_add_amount: addVal,
          p_set_base_amount: setVal,
          p_overall_limit: parsedLimit,
          p_update_overall_limit: true,
        });

        if (error) {
          const msg = error.message || '';
          if (msg.includes('schema cache') || msg.includes('Could not find the function')) {
            setErrorMsg('Database setup incomplete: run database/migrations/001_monthly_allocations.sql in your Supabase SQL Editor first.');
          } else {
            setErrorMsg(msg);
          }
          return;
        }

        addToast(`Updated ${formatMonthLabel(targetMonth)} allocation`, 'success');
        addNotification({
          title: 'Monthly Allocation Updated',
          message: `Available amount is now ${formatINR(previewStats.available)} for ${formatMonthLabel(targetMonth)}.`,
          type: 'success',
        });
      } else {
        const shouldCarry = rolloverMode === 'carry' && Boolean(prevSummary);
        const { error } = await supabase.rpc('perform_monthly_rollover', {
          p_target_month: targetMonth,
          p_base_amount: safeAmount,
          p_overall_limit: parsedLimit,
          p_carry_forward: shouldCarry,
        });

        if (error) {
          const msg = error.message || '';
          if (msg.includes('schema cache') || msg.includes('Could not find the function')) {
            setErrorMsg('Database setup incomplete: run database/migrations/001_monthly_allocations.sql in your Supabase SQL Editor first.');
          } else {
            setErrorMsg(msg);
          }
          return;
        }

        addToast(`${formatMonthLabel(targetMonth)} initialized!`, 'success');
        addNotification({
          title: 'Month Configured',
          message: `Set available amount to ${formatINR(previewStats.available)} for ${formatMonthLabel(targetMonth)}.`,
          type: 'success',
        });
      }

      if (onSaved) onSaved();
      onClose();
    } catch (err) {
      console.error('Error saving monthly allocation:', err);
      setErrorMsg('An unexpected error occurred while saving.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 w-screen h-screen min-h-screen bg-background/60 backdrop-blur-md z-[9999]"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 20, x: '-50%' }}
            animate={{ opacity: 1, scale: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, scale: 0.97, y: 20, x: '-50%' }}
            style={{ left: '50%', top: '50%', translateY: '-50%' }}
            className="fixed w-[94%] max-w-lg z-[10000] p-6 md:p-7 premium-card rounded-3xl max-h-[90vh] overflow-y-auto custom-scrollbar text-foreground"
          >
            <div className="flex justify-between items-center mb-5 pb-4 border-b border-border/20">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-primary/10 rounded-xl text-primary">
                  {isExisting ? <Wallet className="w-5 h-5" /> : <ArrowRightLeft className="w-5 h-5" />}
                </div>
                <div>
                  <h2 className="text-lg font-extrabold tracking-tight">
                    {isExisting ? 'Adjust Monthly Allocation' : 'Set Up Month & Rollover'}
                  </h2>
                  <p className="text-xs text-muted-foreground font-semibold">
                    {formatMonthLabel(targetMonth)}
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 hover:bg-muted rounded-xl text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* New Month Rollover Section */}
              {!isExisting && prevSummary && (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-border/50 bg-muted/25 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-muted-foreground">
                        Previous Month Summary ({prevSummary.label})
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                        Snapshot
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-background/60 rounded-xl p-2.5 border border-border/30">
                        <p className="text-[10px] text-muted-foreground font-semibold">Available</p>
                        <p className="font-extrabold mt-0.5">{formatINR(prevSummary.available)}</p>
                      </div>
                      <div className="bg-background/60 rounded-xl p-2.5 border border-border/30">
                        <p className="text-[10px] text-muted-foreground font-semibold">Expenses</p>
                        <p className="font-extrabold text-danger mt-0.5">{formatINR(prevSummary.expenses)}</p>
                      </div>
                      <div className="bg-background/60 rounded-xl p-2.5 border border-border/30">
                        <p className="text-[10px] text-muted-foreground font-semibold">Remaining</p>
                        <p className={`font-extrabold mt-0.5 ${prevSummary.remaining < 0 ? 'text-danger' : 'text-emerald-500'}`}>
                          {formatINR(prevSummary.remaining)}
                        </p>
                      </div>
                    </div>
                    {prevSummary.remaining < 0 && (
                      <p className="text-[11px] text-amber-500 font-semibold flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        Negative balance is never carried forward. Carry-forward amount is ₹0.00.
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setRolloverMode('carry')}
                      className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        rolloverMode === 'carry'
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border/50 bg-background/50 text-muted-foreground hover:border-border'
                      }`}
                    >
                      <p className="text-xs font-extrabold">Carry Forward</p>
                      <p className="text-[11px] font-semibold mt-1 text-emerald-500">
                        +{formatINR(prevSummary.carryForwardAmount)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRolloverMode('fresh')}
                      className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        rolloverMode === 'fresh'
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border/50 bg-background/50 text-muted-foreground hover:border-border'
                      }`}
                    >
                      <p className="text-xs font-extrabold">Start Fresh</p>
                      <p className="text-[11px] font-semibold mt-1 text-muted-foreground">
                        ₹0.00 carried forward
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* Existing Month Adjustment Mode */}
              {isExisting && (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-border/50 bg-muted/25 p-3.5 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-[10px] text-muted-foreground font-semibold">Base Amount</p>
                      <p className="font-extrabold mt-0.5">{formatINR(currentAllocation.base_amount)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground font-semibold">Carried Forward</p>
                      <p className="font-extrabold text-emerald-500 mt-0.5">
                        {formatINR(currentAllocation.carried_forward_amount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-muted-foreground font-semibold">Current Available</p>
                      <p className="font-extrabold text-primary mt-0.5">
                        {formatINR(getAvailableAmount(currentAllocation))}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 bg-muted/40 border border-border/40 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustMode('add');
                        setAmountInput('');
                      }}
                      className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        adjustMode === 'add' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      Add Funds
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustMode('set');
                        setAmountInput(String(currentAllocation.base_amount ?? 0));
                      }}
                      className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                        adjustMode === 'set' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      Set Base Amount
                    </button>
                  </div>
                </div>
              )}

              {/* Base / Add Amount Input */}
              <div>
                <label htmlFor="alloc-amount" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">
                  {isExisting
                    ? adjustMode === 'add'
                      ? 'Add Amount to Available Money (₹)'
                      : 'New Base Amount (₹)'
                    : 'Base Amount for This Month (₹)'}
                </label>
                <input
                  id="alloc-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder={isExisting && adjustMode === 'add' ? 'e.g. 500 (leave blank to only update limit)' : 'e.g. 1200'}
                  className="w-full bg-background border border-border/80 rounded-xl px-4 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/45 text-foreground"
                />
              </div>

              {/* Independent Overall Spending Limit Input */}
              <div>
                <label htmlFor="alloc-limit" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">
                  Overall Monthly Spending Limit (₹) — Optional & Independent
                </label>
                <input
                  id="alloc-limit"
                  type="number"
                  min="0"
                  step="0.01"
                  value={overallLimitInput}
                  onChange={(e) => setOverallLimitInput(e.target.value)}
                  placeholder="e.g. 900 (leave blank for no overall cap)"
                  className="w-full bg-background border border-border/80 rounded-xl px-4 py-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/45 text-foreground"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Your spending limit is tracked separately from your available money.
                </p>
              </div>

              {/* Live Confirmation Preview */}
              <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 text-primary font-extrabold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Resulting {formatMonthLabel(targetMonth)} Preview</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-semibold">Available Amount</span>
                  <span className="font-extrabold">{formatINR(previewStats.available)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-semibold">Remaining Balance (after {formatINR(currentMonthExpenses)} spent)</span>
                  <span className={`font-extrabold ${previewStats.remaining < 0 ? 'text-danger' : 'text-emerald-500'}`}>
                    {formatINR(previewStats.remaining)}
                  </span>
                </div>
                {previewStats.budgetRemaining !== null && (
                  <div className="flex justify-between pt-1 border-t border-border/30">
                    <span className="text-muted-foreground font-semibold">Budget Remaining (vs {formatINR(parsedLimit)} limit)</span>
                    <span className={`font-extrabold ${previewStats.budgetRemaining < 0 ? 'text-danger' : 'text-primary'}`}>
                      {formatINR(previewStats.budgetRemaining)}
                    </span>
                  </div>
                )}
              </div>

              {errorMsg && (
                <p className="text-xs font-bold text-danger text-center">{errorMsg}</p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-primary text-primary-foreground py-3 rounded-xl font-bold text-xs shadow-xl shadow-primary/20 hover:bg-primary/90 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                {isSubmitting
                  ? 'Saving...'
                  : isExisting
                    ? 'Save Changes'
                    : 'Confirm & Initialize Month'}
              </button>
            </form>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
