import { format, startOfWeek, subWeeks, addDays } from 'date-fns';
import { CATEGORY_COLORS } from './constants';

/**
 * Parse a YYYY-MM-DD (or ISO) string as a local calendar Date to avoid UTC midnight shifts.
 */
export const parseLocalDate = (dateStr) => {
  if (!dateStr) return new Date();
  const [year, month, day] = dateStr.split('T')[0].split('-').map(Number);
  return new Date(year, month - 1, day);
};

/**
 * Return local calendar YYYY-MM key.
 */
export const getLocalMonthKey = (date = new Date()) => {
  return format(date, 'yyyy-MM');
};

/**
 * Return local calendar YYYY-MM-DD string.
 */
export const getLocalDateString = (date = new Date()) => {
  return format(date, 'yyyy-MM-dd');
};

/**
 * Format a YYYY-MM month key into human-readable label (e.g., "December 2026").
 */
export const formatMonthLabel = (monthKey) => {
  if (!monthKey) return '';
  const [year, month] = monthKey.split('-').map(Number);
  return format(new Date(year, month - 1, 1), 'MMMM yyyy');
};

// Calculate Total Expenses
export const calculateTotalExpenses = (expenses) => {
  return expenses.reduce((total, expense) => total + Number(expense.amount || 0), 0);
};

// Filter expenses for a specific local YYYY-MM month key and sum
export const calculateExpensesForMonthKey = (expenses, monthKey = getLocalMonthKey()) => {
  const monthlyExpenses = expenses.filter((expense) => expense.date?.startsWith(monthKey));
  return calculateTotalExpenses(monthlyExpenses);
};

// Backwards-compatible helper using local month key
export const calculateMonthlyExpenses = (expenses, date = new Date()) => {
  return calculateExpensesForMonthKey(expenses, getLocalMonthKey(date));
};

// Compute Available Amount from an allocation record: base_amount + carried_forward_amount
export const getAvailableAmount = (allocation) => {
  if (!allocation) return 0;
  return Number(allocation.base_amount || 0) + Number(allocation.carried_forward_amount || 0);
};

// Remaining Balance = Available Amount - Total Expenses
export const calculateRemainingBalance = (availableAmount, expensesAmount) => {
  return Number(availableAmount || 0) - Number(expensesAmount || 0);
};

// Budget Remaining = Overall Spending Limit - Total Expenses
export const calculateBudgetRemaining = (overallLimit, expensesAmount) => {
  if (overallLimit === null || overallLimit === undefined) return null;
  return Number(overallLimit) - Number(expensesAmount || 0);
};

// Overall Spending Limit utilization
export const calculateOverallBudgetProgress = (overallLimit, spent) => {
  if (overallLimit === null || overallLimit === undefined || Number(overallLimit) <= 0) {
    return {
      spent: Number(spent || 0),
      limit: null,
      remaining: null,
      percent: 0,
      isWarning: false,
      isDanger: false,
    };
  }
  const limit = Number(overallLimit);
  const totalSpent = Number(spent || 0);
  const rawPercent = (totalSpent / limit) * 100;
  return {
    spent: totalSpent,
    limit,
    remaining: limit - totalSpent,
    percent: Math.min(rawPercent, 100),
    rawPercent,
    isWarning: rawPercent >= 80 && rawPercent < 100,
    isDanger: rawPercent >= 100,
  };
};

// Group expenses by category for Pie Charts and breakdowns
export const getExpensesByCategory = (expenses) => {
  const totals = expenses.reduce((acc, expense) => {
    const cat = expense.category || 'Other';
    acc[cat] = (acc[cat] || 0) + Number(expense.amount || 0);
    return acc;
  }, {});

  return Object.keys(totals)
    .map((category) => ({
      name: category,
      value: totals[category],
      color: CATEGORY_COLORS[category] || CATEGORY_COLORS.Other,
    }))
    .sort((a, b) => b.value - a.value);
};

// Generate a 6-month trend array using actual monthly_allocations (no hardcoded fallback)
export const getMonthlyTrend = (expenses, allocationsByMonth = {}) => {
  const result = [];
  const currentDate = new Date();

  for (let i = 5; i >= 0; i--) {
    const d = new Date(currentDate.getFullYear(), currentDate.getMonth() - i, 1);
    const monthKey = getLocalMonthKey(d);
    const spent = calculateExpensesForMonthKey(expenses, monthKey);
    const allocation = allocationsByMonth[monthKey];
    const available = getAvailableAmount(allocation);

    result.push({
      monthKey,
      name: format(d, 'MMM yy'),
      available,
      expenses: spent,
    });
  }

  return result;
};

// Generate weekly spending trend for the last N weeks (default 8 weeks)
export const getWeeklyTrend = (expenses, weeksCount = 8) => {
  const result = [];
  const now = new Date();
  const currentWeekStart = startOfWeek(now, { weekStartsOn: 1 });

  for (let i = weeksCount - 1; i >= 0; i--) {
    const weekStart = subWeeks(currentWeekStart, i);
    const weekEnd = addDays(weekStart, 7);

    const weekExpenses = expenses.filter((exp) => {
      const expDate = parseLocalDate(exp.date);
      return expDate >= weekStart && expDate < weekEnd;
    });

    const spent = calculateTotalExpenses(weekExpenses);

    result.push({
      name: format(weekStart, 'MMM dd'),
      expenses: spent,
      count: weekExpenses.length,
    });
  }

  return result;
};

// Calculate Category Budget Utilization
export const calculateBudgetProgress = (budget, expenses) => {
  const categoryExpenses = expenses.filter(
    (exp) => exp.category === budget.category && exp.date?.startsWith(budget.month)
  );

  const spent = calculateTotalExpenses(categoryExpenses);
  const amount = Number(budget.amount || 0);
  const rawPercent = amount > 0 ? (spent / amount) * 100 : 0;

  return {
    spent,
    percent: Math.min(rawPercent, 100),
    rawPercent,
    isWarning: rawPercent >= 80 && rawPercent < 100,
    isDanger: rawPercent >= 100,
  };
};

// Escape CSV cell safely
const escapeCSV = (value) => {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

/**
 * Generate CSV string containing report summary + filtered transactions.
 */
export const generateMonthlyReportCSV = ({ expenses, summary, dateRangeLabel }) => {
  const lines = [
    ['Expensify Expense Report', dateRangeLabel],
    [],
    ['Summary Metric', 'Amount (INR)'],
    ['Available Amount', Number(summary.availableAmount || 0).toFixed(2)],
    ['Total Spending', Number(summary.totalSpending || 0).toFixed(2)],
    ['Remaining Balance', Number(summary.remainingBalance || 0).toFixed(2)],
    [
      'Overall Spending Limit',
      summary.overallLimit !== null && summary.overallLimit !== undefined
        ? Number(summary.overallLimit).toFixed(2)
        : 'Not Set',
    ],
    [
      'Budget Remaining',
      summary.budgetRemaining !== null && summary.budgetRemaining !== undefined
        ? Number(summary.budgetRemaining).toFixed(2)
        : 'N/A',
    ],
    [],
    ['Date', 'Title', 'Category', 'Payment Method', 'Amount (INR)', 'Notes'],
    ...expenses.map((exp) => [
      exp.date?.split('T')[0] || '',
      exp.title || '',
      exp.category || '',
      exp.payment_method || '',
      Number(exp.amount || 0).toFixed(2),
      exp.notes || '',
    ]),
  ];

  return lines.map((row) => row.map(escapeCSV).join(',')).join('\r\n');
};
