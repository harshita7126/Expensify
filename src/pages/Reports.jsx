import { useState, useEffect, useMemo, useCallback } from 'react';
import { format } from 'date-fns';
import { FileSpreadsheet, Download, Calendar, Sparkles, Receipt } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';
import { useNotificationStore } from '../store/useNotificationStore';
import {
  getLocalMonthKey,
  getLocalDateString,
  parseLocalDate,
  formatMonthLabel,
  getAvailableAmount,
  calculateTotalExpenses,
  calculateRemainingBalance,
  calculateBudgetRemaining,
  getExpensesByCategory,
  generateMonthlyReportCSV,
} from '../lib/calculations';
import { CATEGORY_BADGE_STYLES, CATEGORY_BG_CLASSES } from '../lib/constants';
import { cn, formatINR } from '../lib/utils';
import EmptyState from '../components/EmptyState';

export default function Reports() {
  const { user } = useAuthStore();
  const { addToast } = useNotificationStore();

  const [expenses, setExpenses] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [filterMode, setFilterMode] = useState('month'); // 'month' | 'custom'
  const [selectedMonth, setSelectedMonth] = useState(() => getLocalMonthKey());
  const [startDate, setStartDate] = useState(() => {
    const now = new Date();
    return format(new Date(now.getFullYear(), now.getMonth(), 1), 'yyyy-MM-dd');
  });
  const [endDate, setEndDate] = useState(() => getLocalDateString());

  const fetchReportData = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const [expensesRes, allocRes] = await Promise.all([
        supabase
          .from('expenses')
          .select('*')
          .eq('user_id', user.id)
          .order('date', { ascending: false }),
        supabase
          .from('monthly_allocations')
          .select('*')
          .eq('user_id', user.id),
      ]);

      if (expensesRes.error) {
        console.error('Error fetching expenses for report:', expensesRes.error);
      } else {
        setExpenses(expensesRes.data || []);
      }

      if (allocRes.error) {
        console.error('Error fetching allocations for report:', allocRes.error);
      } else {
        setAllocations(allocRes.data || []);
      }
    } catch (err) {
      console.error('Unexpected error loading reports:', err);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      Promise.resolve().then(() => fetchReportData());
    }
  }, [user, fetchReportData]);

  const filteredExpenses = useMemo(() => {
    if (filterMode === 'month') {
      return expenses.filter((exp) => exp.date?.startsWith(selectedMonth));
    }
    const start = parseLocalDate(startDate);
    const end = parseLocalDate(endDate);
    return expenses.filter((exp) => {
      const d = parseLocalDate(exp.date);
      return d >= start && d <= end;
    });
  }, [expenses, filterMode, selectedMonth, startDate, endDate]);

  const currentMonthAllocation = useMemo(() => {
    if (filterMode !== 'month') return null;
    return allocations.find((a) => a.month === selectedMonth) || null;
  }, [allocations, filterMode, selectedMonth]);

  const summary = useMemo(() => {
    const totalSpending = calculateTotalExpenses(filteredExpenses);
    if (filterMode === 'month') {
      const availableAmount = getAvailableAmount(currentMonthAllocation);
      const remainingBalance = calculateRemainingBalance(availableAmount, totalSpending);
      const overallLimit = currentMonthAllocation?.overall_limit ?? null;
      const budgetRemaining = calculateBudgetRemaining(overallLimit, totalSpending);
      return {
        availableAmount,
        totalSpending,
        remainingBalance,
        overallLimit,
        budgetRemaining,
      };
    }

    // For custom date range spanning arbitrary days, sum allocations of months touched or show N/A if none
    const monthsInRange = new Set();
    const s = parseLocalDate(startDate);
    const e = parseLocalDate(endDate);
    if (s <= e) {
      const cursor = new Date(s.getFullYear(), s.getMonth(), 1);
      const endMonth = new Date(e.getFullYear(), e.getMonth(), 1);
      while (cursor <= endMonth) {
        monthsInRange.add(getLocalMonthKey(cursor));
        cursor.setMonth(cursor.getMonth() + 1);
      }
    }
    const availableAmount = allocations
      .filter((a) => monthsInRange.has(a.month))
      .reduce((sum, a) => sum + getAvailableAmount(a), 0);

    return {
      availableAmount,
      totalSpending,
      remainingBalance: calculateRemainingBalance(availableAmount, totalSpending),
      overallLimit: null,
      budgetRemaining: null,
    };
  }, [filteredExpenses, filterMode, currentMonthAllocation, allocations, startDate, endDate]);

  const categoryBreakdown = useMemo(
    () => getExpensesByCategory(filteredExpenses),
    [filteredExpenses]
  );

  const dateRangeLabel = useMemo(() => {
    if (filterMode === 'month') {
      return formatMonthLabel(selectedMonth);
    }
    return `${startDate} to ${endDate}`;
  }, [filterMode, selectedMonth, startDate, endDate]);

  const handleExportCSV = () => {
    const csv = generateMonthlyReportCSV({
      expenses: filteredExpenses,
      summary,
      dateRangeLabel,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = filterMode === 'month' ? selectedMonth : `${startDate}_to_${endDate}`;
    link.href = url;
    link.setAttribute('download', `expensify-report-${safeName}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast(`Exported report for ${dateRangeLabel}`, 'success');
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 pb-2 border-b border-border/25">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <Sparkles className="w-5 h-5 text-primary" />
            <h1 className="text-3xl font-extrabold tracking-tight text-gradient">Reports & Export</h1>
          </div>
          <p className="text-muted-foreground font-medium text-sm md:text-base">
            Review monthly expense reports and export your transactions to CSV.
          </p>
        </div>

        <button
          onClick={handleExportCSV}
          className="bg-primary text-primary-foreground px-5 py-3 rounded-xl font-bold text-sm shadow-xl shadow-primary/20 hover:bg-primary/90 flex items-center gap-2 transition-all cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Export CSV
        </button>
      </div>

      {/* Filter Controls */}
      <div className="glass-card rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2 bg-muted/40 p-1 rounded-xl border border-border/40">
          <button
            type="button"
            onClick={() => setFilterMode('month')}
            className={cn(
              'px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer',
              filterMode === 'month' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Monthly Report
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('custom')}
            className={cn(
              'px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer',
              filterMode === 'custom' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            Custom Date Range
          </button>
        </div>

        {filterMode === 'month' ? (
          <div className="flex items-center gap-2.5">
            <Calendar className="w-4 h-4 text-muted-foreground" />
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              aria-label="Select report month"
              className="bg-background border border-border/80 rounded-xl px-3.5 py-2 text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/45 cursor-pointer"
            />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Report start date"
              className="bg-background border border-border/80 rounded-xl px-3 py-2 font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/45 cursor-pointer"
            />
            <span className="text-muted-foreground font-bold">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="Report end date"
              className="bg-background border border-border/80 rounded-xl px-3 py-2 font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/45 cursor-pointer"
            />
          </div>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="glass-card rounded-2xl p-5 border border-border/50">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Available Amount</p>
          <p className="text-2xl font-extrabold text-foreground mt-1.5">{formatINR(summary.availableAmount)}</p>
        </div>
        <div className="glass-card rounded-2xl p-5 border border-border/50">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Total Spending</p>
          <p className="text-2xl font-extrabold text-danger mt-1.5">{formatINR(summary.totalSpending)}</p>
        </div>
        <div className="glass-card rounded-2xl p-5 border border-border/50">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Remaining Balance</p>
          <p className={cn('text-2xl font-extrabold mt-1.5', summary.remainingBalance < 0 ? 'text-danger' : 'text-emerald-500')}>
            {formatINR(summary.remainingBalance)}
          </p>
        </div>
        <div className="glass-card rounded-2xl p-5 border border-border/50">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {filterMode === 'month' ? 'Budget Remaining' : 'Transactions Count'}
          </p>
          <p className="text-2xl font-extrabold text-foreground mt-1.5">
            {filterMode === 'month'
              ? summary.budgetRemaining !== null
                ? formatINR(summary.budgetRemaining)
                : 'No Limit'
              : filteredExpenses.length}
          </p>
        </div>
      </div>

      {/* Category Breakdown & Transactions Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="glass-card rounded-2xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <FileSpreadsheet className="w-4 h-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">Category Summary</h3>
          </div>
          {categoryBreakdown.length === 0 ? (
            <p className="text-xs text-muted-foreground font-medium py-6 text-center">
              No category spending in this period.
            </p>
          ) : (
            <div className="space-y-3">
              {categoryBreakdown.map((cat) => {
                const pct = summary.totalSpending > 0 ? (cat.value / summary.totalSpending) * 100 : 0;
                return (
                  <div key={cat.name} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-muted/20 border border-border/30">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={cn('w-2.5 h-2.5 rounded-sm shrink-0', CATEGORY_BG_CLASSES[cat.name] || 'bg-primary')} />
                      <span className="font-bold text-foreground truncate">{cat.name}</span>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-extrabold text-foreground">{formatINR(cat.value)}</p>
                      <p className="text-[10px] text-muted-foreground">{pct.toFixed(0)}%</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 glass-card rounded-2xl overflow-hidden border border-border/60">
          <div className="p-5 border-b border-border/20 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-foreground">Transactions ({filteredExpenses.length})</h3>
              <p className="text-xs text-muted-foreground font-medium">{dateRangeLabel}</p>
            </div>
          </div>

          {filteredExpenses.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={Receipt}
                title="No Transactions Found"
                description="There are no expenses logged within the selected month or date range."
              />
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[420px] custom-scrollbar">
              <table className="w-full text-left text-xs whitespace-nowrap border-collapse">
                <thead className="bg-muted/30 text-muted-foreground border-b border-border/20 sticky top-0">
                  <tr>
                    <th className="px-5 py-3.5 font-bold text-[10px] uppercase tracking-wider">Date</th>
                    <th className="px-5 py-3.5 font-bold text-[10px] uppercase tracking-wider">Title</th>
                    <th className="px-5 py-3.5 font-bold text-[10px] uppercase tracking-wider">Category</th>
                    <th className="px-5 py-3.5 font-bold text-[10px] uppercase tracking-wider">Method</th>
                    <th className="px-5 py-3.5 font-bold text-[10px] uppercase tracking-wider text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/15">
                  {filteredExpenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-muted/25">
                      <td className="px-5 py-3.5 text-muted-foreground font-semibold">
                        {format(parseLocalDate(exp.date), 'MMM dd, yyyy')}
                      </td>
                      <td className="px-5 py-3.5 font-bold text-foreground">{exp.title}</td>
                      <td className="px-5 py-3.5">
                        <span
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-[10px] font-extrabold border',
                            CATEGORY_BADGE_STYLES[exp.category] || 'bg-muted border-border/20 text-muted-foreground'
                          )}
                        >
                          {exp.category}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-muted-foreground font-semibold">{exp.payment_method}</td>
                      <td className="px-5 py-3.5 text-right font-extrabold text-danger">
                        -{formatINR(exp.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
