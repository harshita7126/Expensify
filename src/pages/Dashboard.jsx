import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  IndianRupee,
  CreditCard,
  Wallet,
  ArrowDownRight,
  Sparkles,
  ChevronDown,
  ShieldCheck,
  ArrowRightLeft,
  SlidersHorizontal,
  PieChart as PieIcon,
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { format } from 'date-fns';

import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import {
  calculateExpensesForMonthKey,
  getLocalMonthKey,
  parseLocalDate,
  getAvailableAmount,
  calculateRemainingBalance,
  calculateOverallBudgetProgress,
  getExpensesByCategory,
  formatMonthLabel,
} from '../lib/calculations';
import { CATEGORY_BG_CLASSES } from '../lib/constants';
import { cn, formatINR } from '../lib/utils';
import ExpenseModal from '../components/ExpenseModal';
import MonthSetupModal from '../components/MonthSetupModal';
import EmptyState from '../components/EmptyState';

const themeStyles = {
  primary: {
    bg: 'from-indigo-500/10 to-purple-500/5 hover:border-indigo-500/30',
    iconBg: 'bg-indigo-500/10 text-indigo-500',
    glow: 'group-hover:bg-indigo-500/10',
    border: 'border-indigo-500/10',
    accent: 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20',
  },
  success: {
    bg: 'from-emerald-500/10 to-teal-500/5 hover:border-emerald-500/30',
    iconBg: 'bg-emerald-500/10 text-emerald-500',
    glow: 'group-hover:bg-emerald-500/10',
    border: 'border-emerald-500/10',
    accent: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
  },
  danger: {
    bg: 'from-rose-500/10 to-orange-500/5 hover:border-rose-500/30',
    iconBg: 'bg-rose-500/10 text-rose-500',
    glow: 'group-hover:bg-rose-500/10',
    border: 'border-rose-500/10',
    accent: 'bg-rose-500/10 text-rose-500 border-rose-500/20',
  },
  warning: {
    bg: 'from-amber-500/10 to-yellow-500/5 hover:border-amber-500/30',
    iconBg: 'bg-amber-500/10 text-amber-500',
    glow: 'group-hover:bg-amber-500/10',
    border: 'border-amber-500/10',
    accent: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
  },
};

const StatCard = ({ title, amount, subtitle, badge, icon: Icon, theme, isLoading }) => {
  const styles = themeStyles[theme];

  if (isLoading) {
    return (
      <div
        className={cn(
          'glass-card bg-gradient-to-br rounded-2xl p-6 relative overflow-hidden border animate-pulse',
          styles.border,
          styles.bg
        )}
      >
        <div className="flex justify-between items-start mb-5">
          <div className="w-11 h-11 rounded-xl bg-muted/40" />
          <div className="w-20 h-5 rounded-full bg-muted/45" />
        </div>
        <div>
          <div className="w-24 h-3 bg-muted/30 rounded mb-2.5" />
          <div className="w-32 h-8 bg-muted/40 rounded" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'glass-card bg-gradient-to-br rounded-2xl p-6 relative overflow-hidden group border transition-all duration-200 hover:-translate-y-0.5',
        styles.border,
        styles.bg
      )}
    >
      <div className={cn('absolute -right-6 -top-6 w-24 h-24 rounded-full blur-2xl transition-all duration-500', styles.glow)} />

      <div className="flex justify-between items-start mb-4 relative z-10 gap-2">
        <div className={cn('p-3 rounded-xl', styles.iconBg)}>
          <Icon className="w-5 h-5" />
        </div>
        {badge && (
          <div className={cn('text-[11px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap', styles.accent)}>
            {badge}
          </div>
        )}
      </div>

      <div className="relative z-10">
        <p className="text-muted-foreground text-xs font-bold uppercase tracking-wider mb-1">{title}</p>
        <h3 className="text-2xl xl:text-3xl font-extrabold tracking-tight text-foreground">{amount}</h3>
        {subtitle && (
          <p className="text-[11px] text-muted-foreground font-semibold mt-1.5 truncate">{subtitle}</p>
        )}
      </div>
    </div>
  );
};

export default function Dashboard() {
  const { user } = useAuthStore();
  const [expenses, setExpenses] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [allocations, setAllocations] = useState([]);

  const currentMonthKey = getLocalMonthKey();
  const [timeframe, setTimeframe] = useState('6months');
  const [customStartDate, setCustomStartDate] = useState(() =>
    format(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), 'yyyy-MM-dd')
  );
  const [customEndDate, setCustomEndDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));

  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isMonthSetupOpen, setIsMonthSetupOpen] = useState(false);

  const fetchDashboardData = useCallback(async (showLoading = false) => {
    if (!user) return;
    if (showLoading) {
      Promise.resolve().then(() => setIsLoading(true));
    }
    setFetchError('');
    try {
      const [expensesRes, budgetsRes, allocRes] = await Promise.all([
        supabase
          .from('expenses')
          .select('*')
          .eq('user_id', user.id)
          .order('date', { ascending: false }),
        supabase
          .from('budgets')
          .select('*')
          .eq('user_id', user.id)
          .eq('month', currentMonthKey),
        supabase
          .from('monthly_allocations')
          .select('*')
          .eq('user_id', user.id)
          .order('month', { ascending: false }),
      ]);

      if (expensesRes.error) {
        console.error('Error fetching expenses:', expensesRes.error);
        setFetchError('Failed to load expenses.');
      } else {
        setExpenses(expensesRes.data || []);
      }

      if (budgetsRes.error) {
        console.error('Error fetching budgets:', budgetsRes.error);
      } else {
        setBudgets(budgetsRes.data || []);
      }

      if (allocRes.error) {
        console.error('Error fetching monthly_allocations:', allocRes.error);
      } else {
        setAllocations(allocRes.data || []);
      }
    } catch (err) {
      console.error('Unexpected error fetching dashboard data:', err);
      setFetchError('Unable to load dashboard data.');
    } finally {
      setIsLoading(false);
    }
  }, [user, currentMonthKey]);

  useEffect(() => {
    if (user) {
      Promise.resolve().then(() => fetchDashboardData(true));
    }
  }, [user, fetchDashboardData]);

  const allocationsByMonth = useMemo(() => {
    return allocations.reduce((acc, item) => {
      acc[item.month] = item;
      return acc;
    }, {});
  }, [allocations]);

  const currentAllocation = allocationsByMonth[currentMonthKey] || null;
  const availableAmount = useMemo(() => getAvailableAmount(currentAllocation), [currentAllocation]);
  const currentMonthExpensesList = useMemo(
    () => expenses.filter((exp) => exp.date?.startsWith(currentMonthKey)),
    [expenses, currentMonthKey]
  );
  const currentMonthSpent = useMemo(
    () => calculateExpensesForMonthKey(expenses, currentMonthKey),
    [expenses, currentMonthKey]
  );
  const remainingBalance = useMemo(
    () => calculateRemainingBalance(availableAmount, currentMonthSpent),
    [availableAmount, currentMonthSpent]
  );
  const spendingPercent = useMemo(() => {
    if (availableAmount <= 0) return 0;
    return (currentMonthSpent / availableAmount) * 100;
  }, [availableAmount, currentMonthSpent]);

  const overallProgress = useMemo(
    () => calculateOverallBudgetProgress(currentAllocation?.overall_limit, currentMonthSpent),
    [currentAllocation, currentMonthSpent]
  );

  const categoryBreakdown = useMemo(
    () => getExpensesByCategory(currentMonthExpensesList),
    [currentMonthExpensesList]
  );

  const [isTimeframeDropdownOpen, setIsTimeframeDropdownOpen] = useState(false);
  const timeframeRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (timeframeRef.current && !timeframeRef.current.contains(event.target)) {
        setIsTimeframeDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const dynamicTrendData = useMemo(() => {
    const result = [];
    const now = new Date();

    if (timeframe === 'week') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const dayString = format(d, 'yyyy-MM-dd');
        const spent = expenses
          .filter((exp) => exp.date?.startsWith(dayString))
          .reduce((sum, exp) => sum + Number(exp.amount || 0), 0);

        result.push({
          name: format(d, 'eee'),
          available: 0,
          expenses: spent,
        });
      }
    } else if (timeframe === 'month') {
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const dayString = format(d, 'yyyy-MM-dd');
        const spent = expenses
          .filter((exp) => exp.date?.startsWith(dayString))
          .reduce((sum, exp) => sum + Number(exp.amount || 0), 0);

        result.push({
          name: format(d, 'MMM dd'),
          available: 0,
          expenses: spent,
        });
      }
    } else if (timeframe === '3months') {
      for (let i = 11; i >= 0; i--) {
        const startWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (i + 1) * 7);
        startWeek.setHours(0, 0, 0, 0);
        const endWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7 + 1);
        endWeek.setHours(0, 0, 0, 0);

        const spent = expenses
          .filter((exp) => {
            const expDate = parseLocalDate(exp.date);
            return expDate >= startWeek && expDate < endWeek;
          })
          .reduce((sum, exp) => sum + Number(exp.amount || 0), 0);

        result.push({
          name: format(startWeek, 'MMM dd'),
          available: 0,
          expenses: spent,
        });
      }
    } else if (timeframe === '6months') {
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const mKey = getLocalMonthKey(d);
        const spent = calculateExpensesForMonthKey(expenses, mKey);
        const avail = getAvailableAmount(allocationsByMonth[mKey]);

        result.push({
          name: format(d, 'MMM yy'),
          available: avail,
          expenses: spent,
        });
      }
    } else if (timeframe === 'custom') {
      const start = parseLocalDate(customStartDate);
      const end = parseLocalDate(customEndDate);
      if (start <= end) {
        const diffDays = Math.ceil(Math.abs(end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays <= 14) {
          for (let i = diffDays; i >= 0; i--) {
            const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
            if (d >= start) {
              const dayString = format(d, 'yyyy-MM-dd');
              const spent = expenses
                .filter((exp) => exp.date?.startsWith(dayString))
                .reduce((sum, exp) => sum + Number(exp.amount || 0), 0);
              result.push({ name: format(d, 'MMM dd'), available: 0, expenses: spent });
            }
          }
        } else if (diffDays <= 90) {
          const numWeeks = Math.ceil(diffDays / 7);
          for (let i = numWeeks - 1; i >= 0; i--) {
            const startW = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (i + 1) * 7);
            startW.setHours(0, 0, 0, 0);
            const endW = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i * 7 + 1);
            endW.setHours(0, 0, 0, 0);
            const actualStart = startW < start ? start : startW;
            const spent = expenses
              .filter((exp) => {
                const expDate = parseLocalDate(exp.date);
                return expDate >= actualStart && expDate < endW;
              })
              .reduce((sum, exp) => sum + Number(exp.amount || 0), 0);
            result.push({ name: format(actualStart, 'MMM dd'), available: 0, expenses: spent });
          }
        } else {
          const startMonth = start.getFullYear() * 12 + start.getMonth();
          const endMonth = end.getFullYear() * 12 + end.getMonth();
          const numMonths = endMonth - startMonth;
          for (let i = numMonths; i >= 0; i--) {
            const d = new Date(end.getFullYear(), end.getMonth() - i, 1);
            const mKey = getLocalMonthKey(d);
            const spent = expenses
              .filter((exp) => {
                const expDate = parseLocalDate(exp.date);
                return exp.date?.startsWith(mKey) && expDate >= start && expDate <= end;
              })
              .reduce((sum, exp) => sum + Number(exp.amount || 0), 0);
            result.push({
              name: format(d, 'MMM yy'),
              available: getAvailableAmount(allocationsByMonth[mKey]),
              expenses: spent,
            });
          }
        }
      }
    }

    return result;
  }, [expenses, allocationsByMonth, timeframe, customStartDate, customEndDate]);

  const showAvailableArea = useMemo(() => {
    if (timeframe === '6months') return true;
    if (timeframe === 'custom') {
      const start = parseLocalDate(customStartDate);
      const end = parseLocalDate(customEndDate);
      const diffDays = Math.ceil(Math.abs(end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      return diffDays > 90;
    }
    return false;
  }, [timeframe, customStartDate, customEndDate]);

  const chartTitle = useMemo(() => {
    if (timeframe === 'week') return 'Weekly Spending Overview';
    if (timeframe === 'month') return 'Daily Spending Overview';
    if (timeframe === '3months') return '3-Month Spending Overview';
    if (timeframe === '6months') return '6-Month Spending History';
    return 'Custom Spending History';
  }, [timeframe]);

  const chartDesc = useMemo(() => {
    if (timeframe === 'week' || timeframe === 'month' || timeframe === '3months') {
      return 'Monitor your day-to-day and weekly spending patterns';
    }
    return 'Compare your monthly available amount against actual spending';
  }, [timeframe]);

  const greeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 18) return 'Good Afternoon';
    return 'Good Evening';
  };

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-8">
      <ExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => {
          setIsExpenseModalOpen(false);
          fetchDashboardData();
        }}
      />

      <MonthSetupModal
        isOpen={isMonthSetupOpen}
        onClose={() => setIsMonthSetupOpen(false)}
        targetMonth={currentMonthKey}
        currentAllocation={currentAllocation}
        allAllocations={allocations}
        expenses={expenses}
        onSaved={() => fetchDashboardData()}
      />

      {/* Header Welcome Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 pb-6 border-b border-border/10">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <Sparkles className="w-5 h-5 text-primary" />
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-gradient">
              {greeting()}, {user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'}
            </h1>
          </div>
          <p className="text-muted-foreground font-medium text-sm md:text-base">
            Overview for {formatMonthLabel(currentMonthKey)} — track your available funds, spending limit, and remaining balance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setIsMonthSetupOpen(true)}
            className="bg-muted/60 hover:bg-muted text-foreground border border-border/60 px-4 py-3 rounded-xl font-bold text-xs flex items-center gap-2 transition-all cursor-pointer"
          >
            {currentAllocation ? (
              <>
                <SlidersHorizontal className="w-4 h-4 text-primary" />
                Adjust Month
              </>
            ) : (
              <>
                <ArrowRightLeft className="w-4 h-4 text-primary" />
                Set Up {format(new Date(), 'MMM')}
              </>
            )}
          </button>

          <button
            onClick={() => setIsExpenseModalOpen(true)}
            className="bg-primary text-primary-foreground px-6 py-3 rounded-xl font-bold text-sm shadow-xl shadow-primary/20 hover:bg-primary/90 flex items-center gap-2 transition-all cursor-pointer"
          >
            <IndianRupee className="w-4 h-4" />
            Add Expense
          </button>
        </div>
      </div>

      {fetchError && (
        <div className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs font-bold text-danger">
          {fetchError}
        </div>
      )}

      {/* Rollover / Setup Prompt when current month has no allocation yet */}
      {!isLoading && !currentAllocation && (
        <div className="glass-card rounded-2xl p-5 border border-primary/25 bg-primary/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-foreground">
                Set up {formatMonthLabel(currentMonthKey)}
              </h3>
              <p className="text-xs text-muted-foreground font-medium mt-0.5">
                Choose to carry forward your previous remaining balance or start fresh with a new available amount and optional spending limit.
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsMonthSetupOpen(true)}
            className="bg-primary text-primary-foreground px-4 py-2.5 rounded-xl font-bold text-xs shadow-md shadow-primary/20 hover:bg-primary/90 transition-all cursor-pointer shrink-0"
          >
            Configure Month
          </button>
        </div>
      )}

      {/* Grid of Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard
          title="Available Amount"
          amount={formatINR(availableAmount)}
          subtitle={
            currentAllocation
              ? Number(currentAllocation.carried_forward_amount || 0) > 0
                ? `Base ${formatINR(currentAllocation.base_amount)} + Carried ${formatINR(currentAllocation.carried_forward_amount)}`
                : 'Base allocation for this month'
              : 'Not configured for this month'
          }
          badge={currentAllocation ? format(new Date(), 'MMM yyyy') : 'Setup needed'}
          icon={Wallet}
          theme="primary"
          isLoading={isLoading}
        />

        <StatCard
          title="Total Spending"
          amount={formatINR(currentMonthSpent)}
          subtitle={`${currentMonthExpensesList.length} transaction${currentMonthExpensesList.length === 1 ? '' : 's'} this month`}
          badge={availableAmount > 0 ? `${spendingPercent.toFixed(0)}% of available` : undefined}
          icon={CreditCard}
          theme="danger"
          isLoading={isLoading}
        />

        <StatCard
          title="Remaining Balance"
          amount={formatINR(remainingBalance)}
          subtitle="Available Amount - Total Spending"
          badge={remainingBalance < 0 ? 'Over available' : 'Available left'}
          icon={IndianRupee}
          theme={remainingBalance < 0 ? 'danger' : 'success'}
          isLoading={isLoading}
        />

        <StatCard
          title="Overall Spending Limit"
          amount={overallProgress.limit !== null ? formatINR(overallProgress.limit) : 'Not Set'}
          subtitle={
            overallProgress.remaining !== null
              ? `Budget Remaining: ${formatINR(overallProgress.remaining)}`
              : 'Set an independent monthly cap'
          }
          badge={
            overallProgress.limit !== null
              ? overallProgress.isDanger
                ? 'Limit exceeded'
                : overallProgress.isWarning
                  ? 'Near limit'
                  : `${overallProgress.percent.toFixed(0)}% used`
              : 'Optional'
          }
          icon={ShieldCheck}
          theme={overallProgress.isDanger ? 'danger' : overallProgress.isWarning ? 'warning' : 'warning'}
          isLoading={isLoading}
        />
      </div>

      {/* Budget Summary & Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Budget Summary Card */}
        <div className="glass-card rounded-2xl p-6 md:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 mb-5">
              <div>
                <h3 className="text-lg font-bold text-foreground">Budget Summary</h3>
                <p className="text-xs text-muted-foreground font-medium mt-0.5">
                  Overall spending limit & current-month category caps
                </p>
              </div>
              <Link
                to="/budgets"
                className="text-xs font-bold text-primary hover:underline whitespace-nowrap"
              >
                Manage Budgets →
              </Link>
            </div>

            {overallProgress.limit !== null ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-muted/30 border border-border/30">
                    <p className="text-[10px] text-muted-foreground font-bold uppercase">Spending Limit</p>
                    <p className="text-sm font-extrabold text-foreground mt-1">{formatINR(overallProgress.limit)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-muted/30 border border-border/30">
                    <p className="text-[10px] text-muted-foreground font-bold uppercase">Total Spent</p>
                    <p className="text-sm font-extrabold text-danger mt-1">{formatINR(overallProgress.spent)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-muted/30 border border-border/30">
                    <p className="text-[10px] text-muted-foreground font-bold uppercase">Budget Remaining</p>
                    <p className={`text-sm font-extrabold mt-1 ${overallProgress.remaining < 0 ? 'text-danger' : 'text-emerald-500'}`}>
                      {formatINR(overallProgress.remaining)}
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-bold mb-1.5">
                    <span className="text-muted-foreground">Limit Utilization</span>
                    <span className={overallProgress.isDanger ? 'text-danger' : 'text-foreground'}>
                      {overallProgress.rawPercent.toFixed(0)}%
                    </span>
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
                </div>
              </div>
            ) : (
              <div className="p-5 rounded-2xl border border-dashed border-border/60 bg-muted/15 text-center">
                <p className="text-xs font-bold text-foreground">No Overall Monthly Limit Set</p>
                <p className="text-[11px] text-muted-foreground mt-1 mb-3">
                  Set one overall spending limit for {formatMonthLabel(currentMonthKey)} without needing separate category budgets.
                </p>
                <button
                  onClick={() => setIsMonthSetupOpen(true)}
                  className="bg-primary/10 text-primary hover:bg-primary/20 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  Set Overall Limit
                </button>
              </div>
            )}
          </div>

          <div className="mt-5 pt-4 border-t border-border/20 flex items-center justify-between text-xs">
            <span className="text-muted-foreground font-semibold">
              Active category budgets ({format(new Date(), 'MMM yyyy')}):
            </span>
            <span className="font-extrabold text-foreground px-2.5 py-1 rounded-lg bg-muted/40 border border-border/30">
              {budgets.length} {budgets.length === 1 ? 'category' : 'categories'}
            </span>
          </div>
        </div>

        {/* Category-wise Spending Breakdown */}
        <div className="glass-card rounded-2xl p-6 md:p-7 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h3 className="text-lg font-bold text-foreground">Category Breakdown</h3>
              <p className="text-xs text-muted-foreground font-medium mt-0.5">
                Where your money went in {formatMonthLabel(currentMonthKey)}
              </p>
            </div>
            <Link
              to="/analytics"
              className="text-xs font-bold text-primary hover:underline whitespace-nowrap"
            >
              Full Analytics →
            </Link>
          </div>

          {categoryBreakdown.length === 0 ? (
            <div className="py-6">
              <EmptyState
                icon={PieIcon}
                title="No Spending This Month"
                description="Log an expense to see your category-wise breakdown."
              />
            </div>
          ) : (
            <div className="space-y-3.5 max-h-[230px] overflow-y-auto pr-1 custom-scrollbar">
              {categoryBreakdown.map((cat) => {
                const pct = currentMonthSpent > 0 ? (cat.value / currentMonthSpent) * 100 : 0;
                return (
                  <div key={cat.name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={cn('w-2.5 h-2.5 rounded-sm shrink-0', CATEGORY_BG_CLASSES[cat.name] || 'bg-primary')} />
                        <span className="font-bold text-foreground truncate">{cat.name}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[11px] font-semibold text-muted-foreground">{pct.toFixed(0)}%</span>
                        <span className="font-extrabold text-foreground">{formatINR(cat.value)}</span>
                      </div>
                    </div>
                    <div className="h-2 w-full bg-muted/60 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${Math.min(pct, 100)}%`, backgroundColor: cat.color }}
                        className="h-full rounded-full transition-all duration-500"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Analytical Section: 6-Month Spending History + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Trend Area Chart Card */}
        <div className="lg:col-span-2 glass-card rounded-2xl p-6 md:p-8">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <div>
              <h3 className="text-lg font-bold text-foreground">{chartTitle}</h3>
              <p className="text-xs text-muted-foreground font-medium mt-0.5">{chartDesc}</p>
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto relative" ref={timeframeRef}>
              {timeframe === 'custom' && (
                <div className="flex items-center gap-2 bg-muted/40 border border-border/50 px-3 py-1.5 rounded-xl text-xs font-semibold">
                  <span className="text-muted-foreground font-bold">Range:</span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    aria-label="Start date"
                    className="bg-transparent border-none text-foreground outline-none cursor-pointer font-bold w-[110px]"
                  />
                  <span className="text-muted-foreground font-medium">to</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    aria-label="End date"
                    className="bg-transparent border-none text-foreground outline-none cursor-pointer font-bold w-[110px]"
                  />
                </div>
              )}

              <div className="relative">
                <button
                  onClick={() => setIsTimeframeDropdownOpen(!isTimeframeDropdownOpen)}
                  className="flex items-center justify-between gap-2.5 px-4 py-2.5 bg-muted/50 border border-border/80 rounded-xl text-xs font-extrabold text-foreground cursor-pointer hover:bg-muted transition-all duration-200 min-w-[140px]"
                >
                  <span>
                    {timeframe === 'week' && 'Last Week'}
                    {timeframe === 'month' && 'Last Month'}
                    {timeframe === '3months' && 'Last 3 Months'}
                    {timeframe === '6months' && 'Last 6 Months'}
                    {timeframe === 'custom' && 'Custom Range'}
                  </span>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-muted-foreground transition-transform duration-200"
                    style={{ transform: isTimeframeDropdownOpen ? 'rotate(180deg)' : 'rotate(0)' }}
                  />
                </button>

                <AnimatePresence>
                  {isTimeframeDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.96 }}
                      transition={{ duration: 0.15, ease: 'easeOut' }}
                      className="absolute right-0 top-12 w-44 bg-card border border-border/60 rounded-xl shadow-2xl p-1.5 z-40 text-foreground"
                    >
                      {[
                        { key: 'week', label: 'Last Week' },
                        { key: 'month', label: 'Last Month' },
                        { key: '3months', label: 'Last 3 Months' },
                        { key: '6months', label: 'Last 6 Months' },
                        { key: 'custom', label: 'Custom Range' },
                      ].map((opt) => (
                        <button
                          key={opt.key}
                          onClick={() => {
                            setTimeframe(opt.key);
                            setIsTimeframeDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-all duration-150 ${
                            timeframe === opt.key
                              ? 'bg-primary/10 text-primary font-bold'
                              : 'hover:bg-muted/70 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          {isLoading ? (
            <div className="h-[300px] w-full flex items-center justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
          ) : (
            <div className="h-[300px] w-full mt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dynamicTrendData} margin={{ top: 15, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorAvailable" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.12} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorExpense" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.12} />
                      <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" opacity={0.08} />
                  <XAxis
                    dataKey="name"
                    stroke="var(--muted-foreground)"
                    fontSize={10}
                    fontWeight={600}
                    tickLine={false}
                    axisLine={false}
                    dy={10}
                    minTickGap={24}
                  />
                  <YAxis
                    stroke="var(--muted-foreground)"
                    fontSize={10}
                    fontWeight={600}
                    tickLine={false}
                    axisLine={false}
                    dx={-4}
                    tickFormatter={(value) => (value >= 1000 ? `₹${(value / 1000).toFixed(0)}k` : `₹${value}`)}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="bg-card border border-border p-3.5 rounded-xl shadow-lg text-xs min-w-[150px]">
                            <p className="text-[10px] font-black text-muted-foreground mb-2 uppercase tracking-wider border-b border-border pb-1.5">
                              {label}
                            </p>
                            <div className="space-y-1.5">
                              {payload.map((item, idx) => (
                                <div key={idx} className="flex items-center justify-between gap-4">
                                  <div className="flex items-center gap-2">
                                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: item.color }} />
                                    <span className="text-muted-foreground font-semibold">{item.name}</span>
                                  </div>
                                  <span className="font-extrabold text-foreground">{formatINR(item.value)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  {showAvailableArea && (
                    <Area
                      type="monotone"
                      dataKey="available"
                      name="Available Amount"
                      stroke="#10b981"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#colorAvailable)"
                      activeDot={{ r: 4, strokeWidth: 1, stroke: 'var(--background)' }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="expenses"
                    name="Total Spending"
                    stroke="#f43f5e"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorExpense)"
                    activeDot={{ r: 4, strokeWidth: 1, stroke: 'var(--background)' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Recent Transactions List Panel */}
        <div className="glass-card rounded-2xl p-6 md:p-8">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-lg font-bold text-foreground">Recent Transactions</h3>
              <p className="text-xs text-muted-foreground font-medium mt-0.5">Your latest logged expenses</p>
            </div>
            <Link to="/expenses" className="text-xs font-bold text-primary hover:underline">
              View All
            </Link>
          </div>

          {isLoading ? (
            <div className="space-y-3.5 animate-pulse pr-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center justify-between p-3.5 rounded-2xl bg-muted/20">
                  <div className="flex items-center gap-3.5 w-full">
                    <div className="w-10 h-10 rounded-xl bg-muted/30 shrink-0" />
                    <div className="w-full space-y-2">
                      <div className="w-1/2 h-3.5 bg-muted/30 rounded" />
                      <div className="w-1/3 h-2.5 bg-muted/20 rounded" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto pr-1 max-h-[300px] custom-scrollbar">
              {expenses.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={IndianRupee}
                    title="No Transactions Yet"
                    description="Add your first expense to start tracking your spending."
                    actionLabel="Add Expense"
                    onAction={() => setIsExpenseModalOpen(true)}
                  />
                </div>
              ) : (
                expenses.slice(0, 5).map((expense) => (
                  <div
                    key={expense.id}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-muted/20 hover:bg-muted/50 border border-transparent hover:border-border/40 transition-all duration-200 group"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-danger/10 flex items-center justify-center shrink-0">
                        <ArrowDownRight className="w-5 h-5 text-danger" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-foreground truncate">{expense.title}</p>
                        <p className="text-[10px] text-muted-foreground font-medium mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
                          <span className="bg-muted border border-border/20 px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0">
                            {expense.category}
                          </span>
                          <span className="opacity-60 shrink-0">•</span>
                          <span className="shrink-0">{format(parseLocalDate(expense.date), 'MMM dd')}</span>
                        </p>
                      </div>
                    </div>
                    <div className="font-extrabold text-sm whitespace-nowrap text-foreground pl-2">
                      -{formatINR(expense.amount)}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
