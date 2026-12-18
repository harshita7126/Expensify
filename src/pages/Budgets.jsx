import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, Wallet, Edit2, Sparkles, AlertTriangle, ShieldCheck, SlidersHorizontal } from 'lucide-react';

import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import {
  calculateBudgetProgress,
  calculateExpensesForMonthKey,
  calculateOverallBudgetProgress,
  formatMonthLabel,
  getLocalMonthKey,
} from '../lib/calculations';
import { CATEGORY_BG_CLASSES, CATEGORY_BORDER_CLASSES } from '../lib/constants';
import { cn, formatINR } from '../lib/utils';
import BudgetModal from '../components/BudgetModal';
import MonthSetupModal from '../components/MonthSetupModal';
import EmptyState from '../components/EmptyState';

export default function Budgets() {
  const { user } = useAuthStore();
  const [budgets, setBudgets] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMonthSetupOpen, setIsMonthSetupOpen] = useState(false);
  const [budgetToEdit, setBudgetToEdit] = useState(undefined);

  const currentMonth = getLocalMonthKey();

  const fetchData = useCallback(async () => {
    if (!user) return;
    try {
      const [budgetsRes, expensesRes, allocRes] = await Promise.all([
        supabase.from('budgets').select('*').eq('user_id', user.id),
        supabase.from('expenses').select('*').eq('user_id', user.id),
        supabase.from('monthly_allocations').select('*').eq('user_id', user.id),
      ]);

      if (budgetsRes.error) {
        console.error('Error fetching budgets:', budgetsRes.error);
      } else if (budgetsRes.data) {
        setBudgets(budgetsRes.data);
      }

      if (expensesRes.error) {
        console.error('Error fetching expenses:', expensesRes.error);
      } else if (expensesRes.data) {
        setExpenses(expensesRes.data);
      }

      if (allocRes.error) {
        console.error('Error fetching monthly_allocations:', allocRes.error);
      } else if (allocRes.data) {
        setAllocations(allocRes.data);
      }
    } catch (err) {
      console.error('Unexpected error fetching data:', err);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      Promise.resolve().then(() => fetchData());
    }
  }, [user, fetchData]);

  const currentMonthBudgets = useMemo(
    () => budgets.filter((b) => b.month === currentMonth),
    [budgets, currentMonth]
  );

  const currentAllocation = useMemo(
    () => allocations.find((a) => a.month === currentMonth) || null,
    [allocations, currentMonth]
  );

  const currentMonthSpent = useMemo(
    () => calculateExpensesForMonthKey(expenses, currentMonth),
    [expenses, currentMonth]
  );

  const overallProgress = useMemo(
    () => calculateOverallBudgetProgress(currentAllocation?.overall_limit, currentMonthSpent),
    [currentAllocation, currentMonthSpent]
  );

  const handleEdit = (budget) => {
    setBudgetToEdit(budget);
    setIsModalOpen(true);
  };

  const handleCreate = () => {
    setBudgetToEdit(undefined);
    setIsModalOpen(true);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <BudgetModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          fetchData();
        }}
        budgetToEdit={budgetToEdit}
        existingBudgets={budgets}
      />

      <MonthSetupModal
        isOpen={isMonthSetupOpen}
        onClose={() => setIsMonthSetupOpen(false)}
        targetMonth={currentMonth}
        currentAllocation={currentAllocation}
        allAllocations={allocations}
        expenses={expenses}
        onSaved={() => fetchData()}
      />

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 pb-2 border-b border-border/25">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <Sparkles className="w-5 h-5 text-primary" />
            <motion.h1
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="text-3xl font-extrabold tracking-tight text-gradient"
            >
              Budgets
            </motion.h1>
          </div>
          <p className="text-muted-foreground font-medium text-sm md:text-base">
            Set your overall monthly spending limit and optional category limits for {formatMonthLabel(currentMonth)}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setIsMonthSetupOpen(true)}
            className="bg-muted/60 hover:bg-muted text-foreground border border-border/60 px-4 py-3 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 text-primary" />
            {overallProgress.limit !== null ? 'Edit Overall Limit' : 'Set Overall Limit'}
          </button>

          <button
            onClick={handleCreate}
            className="bg-primary text-primary-foreground px-5 py-3 rounded-xl font-bold text-sm shadow-xl shadow-primary/20 hover:bg-primary/90 flex items-center gap-2 transition-all cursor-pointer"
          >
            <Wallet className="w-4 h-4" />
            Add Category Limit
          </button>
        </div>
      </div>

      {/* Primary Overall Monthly Spending Limit Card */}
      <div className="glass-card rounded-2xl p-6 md:p-7 border border-primary/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-foreground">
                Overall Monthly Spending Limit
              </h2>
              <p className="text-xs text-muted-foreground font-medium">
                Primary monthly spending cap for {formatMonthLabel(currentMonth)} (independent of your Available Amount)
              </p>
            </div>
          </div>

          <button
            onClick={() => setIsMonthSetupOpen(true)}
            className="text-xs font-bold text-primary hover:bg-primary/10 px-3.5 py-2 rounded-xl border border-primary/20 transition-colors cursor-pointer self-start sm:self-auto"
          >
            {overallProgress.limit !== null ? 'Adjust Limit' : 'Set Overall Limit'}
          </button>
        </div>

        {overallProgress.limit !== null ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-muted/30 border border-border/30">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Overall Spending Limit</p>
                <p className="text-xl font-extrabold text-foreground mt-1">{formatINR(overallProgress.limit)}</p>
              </div>
              <div className="p-4 rounded-xl bg-muted/30 border border-border/30">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Total Spent</p>
                <p className="text-xl font-extrabold text-danger mt-1">{formatINR(overallProgress.spent)}</p>
              </div>
              <div className="p-4 rounded-xl bg-muted/30 border border-border/30">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Budget Remaining</p>
                <p className={cn('text-xl font-extrabold mt-1', overallProgress.remaining < 0 ? 'text-danger' : 'text-emerald-500')}>
                  {formatINR(overallProgress.remaining)}
                </p>
              </div>
            </div>

            <div className="h-3 w-full bg-muted rounded-full overflow-hidden border border-border/20">
              <div
                style={{ width: `${overallProgress.percent}%` }}
                className={cn(
                  'h-full rounded-full transition-all duration-500',
                  overallProgress.isDanger
                    ? 'bg-danger'
                    : overallProgress.isWarning
                      ? 'bg-amber-500'
                      : 'bg-primary'
                )}
              />
            </div>

            <div className="flex items-center justify-between text-xs font-bold">
              <span
                className={cn(
                  'text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-md border',
                  overallProgress.isDanger
                    ? 'bg-danger/10 text-danger border-danger/20'
                    : overallProgress.isWarning
                      ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                      : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                )}
              >
                {overallProgress.isDanger
                  ? 'Limit Exceeded'
                  : overallProgress.isWarning
                    ? 'Approaching Limit'
                    : 'Within Limit'}
              </span>
              <span className="text-muted-foreground">
                {overallProgress.rawPercent.toFixed(0)}% of overall limit used
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border/60 bg-muted/15 p-5 text-center">
            <p className="text-xs font-bold text-foreground">No Overall Spending Limit Configured</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              Set a single overall monthly spending limit to track Budget Remaining without needing separate category budgets.
            </p>
          </div>
        )}
      </div>

      {/* Optional Category Budgets Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-foreground">Category Budgets (Optional)</h2>
            <p className="text-xs text-muted-foreground font-medium">
              Track individual category caps alongside your overall spending limit.
            </p>
          </div>
          <span className="text-xs font-bold text-muted-foreground">
            {currentMonthBudgets.length} active in {formatMonthLabel(currentMonth)}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {currentMonthBudgets.map((budget) => {
            const { spent, percent, rawPercent, isWarning, isDanger } = calculateBudgetProgress(budget, expenses);

            return (
              <div
                key={budget.id}
                className={cn(
                  'glass-card rounded-2xl p-6 relative overflow-hidden group border transition-all duration-300 shadow-sm hover:shadow-md hover:-translate-y-0.5',
                  CATEGORY_BORDER_CLASSES[budget.category] || 'border-border/60'
                )}
              >
                <div className="flex justify-between items-center mb-5 relative z-10">
                  <div className="flex items-center gap-3">
                    <div className={cn('w-3.5 h-3.5 rounded-md', CATEGORY_BG_CLASSES[budget.category] || 'bg-primary')} />
                    <h3 className="font-extrabold text-base text-foreground tracking-tight">{budget.category}</h3>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      onClick={() => handleEdit(budget)}
                      aria-label="Edit Budget"
                      className="opacity-70 group-hover:opacity-100 p-2 hover:bg-muted/70 rounded-xl transition-all border border-transparent hover:border-border/30 cursor-pointer"
                    >
                      <Edit2 className="w-4 h-4 text-muted-foreground" />
                    </button>
                    {isDanger ? (
                      <AlertCircle className="w-5 h-5 text-danger" />
                    ) : isWarning ? (
                      <AlertTriangle className="w-5 h-5 text-amber-500" />
                    ) : null}
                  </div>
                </div>

                <div className="mb-3.5 flex justify-between text-xs font-bold text-muted-foreground">
                  <span>Spent: <span className="text-foreground font-extrabold">{formatINR(spent)}</span></span>
                  <span>Limit: <span className="text-foreground font-extrabold">{formatINR(budget.amount)}</span></span>
                </div>

                <div className="h-3 w-full bg-muted rounded-full overflow-hidden border border-border/20 shadow-inner">
                  <div
                    style={{ width: `${Math.min(percent, 100)}%` }}
                    className={cn(
                      'h-full rounded-full transition-all duration-500',
                      isDanger
                        ? 'bg-danger'
                        : isWarning
                          ? 'bg-amber-500'
                          : CATEGORY_BG_CLASSES[budget.category] || 'bg-primary'
                    )}
                  />
                </div>

                <div className="mt-3.5 flex items-center justify-between">
                  <span
                    className={cn(
                      'text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md border',
                      isDanger
                        ? 'bg-danger/10 text-danger border-danger/20'
                        : isWarning
                          ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                          : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                    )}
                  >
                    {isDanger ? 'Overspent' : isWarning ? 'Warning limit' : 'Under control'}
                  </span>
                  <span className="text-[11px] font-bold text-muted-foreground/90">
                    {rawPercent.toFixed(0)}% Used
                  </span>
                </div>
              </div>
            );
          })}

          {currentMonthBudgets.length === 0 && (
            <div className="col-span-full py-6">
              <EmptyState
                icon={Wallet}
                title="No Category Budgets Set"
                description="Category budgets are optional. Add one only if you want to cap a specific category like Food, Mobile Recharge, or Petrol."
                actionLabel="Add Category Limit"
                onAction={handleCreate}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
