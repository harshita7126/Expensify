import { useMemo, useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
  AreaChart,
  Area,
} from 'recharts';
import { useNavigate } from 'react-router-dom';

import {
  getExpensesByCategory,
  getMonthlyTrend,
  getWeeklyTrend,
  calculateTotalExpenses,
  getLocalMonthKey,
  formatMonthLabel,
} from '../lib/calculations';
import { CATEGORY_BG_CLASSES } from '../lib/constants';
import { cn, formatINR } from '../lib/utils';
import { PieChart as PieIcon, BarChart2, TrendingUp, Sparkles } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/useAuthStore';

export default function Analytics() {
  const { user } = useAuthStore();
  const [expenses, setExpenses] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeSector, setActiveSector] = useState(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0, width: 300, height: 300 });
  const containerRef = useRef(null);
  const navigate = useNavigate();

  const currentMonthKey = getLocalMonthKey();

  const handleChartMouseMove = (e, entry) => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setMousePos({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      });
    }
    if (entry && activeSector?.name !== entry.name) {
      setActiveSector(entry);
    }
  };

  const tooltipStyle = useMemo(() => {
    if (!activeSector) {
      return { left: 0, top: 0 };
    }
    const tooltipWidth = 140;
    const tooltipHeight = 90;
    const left = Math.max(8, Math.min(mousePos.x + 15, mousePos.width - tooltipWidth - 8));
    const top = Math.max(8, Math.min(mousePos.y + 15, mousePos.height - tooltipHeight - 8));
    return { left, top };
  }, [activeSector, mousePos]);

  useEffect(() => {
    const fetchData = async () => {
      if (!user) return;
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
        console.error('Unexpected error fetching analytics data:', err);
      } finally {
        setIsLoading(false);
      }
    };

    if (user) {
      fetchData();
    }
  }, [user]);

  const allocationsByMonth = useMemo(() => {
    return allocations.reduce((acc, item) => {
      acc[item.month] = item;
      return acc;
    }, {});
  }, [allocations]);

  const currentMonthExpenses = useMemo(() => {
    return expenses.filter((expense) => expense.date?.startsWith(currentMonthKey));
  }, [expenses, currentMonthKey]);

  const categoryData = useMemo(() => getExpensesByCategory(currentMonthExpenses), [currentMonthExpenses]);
  const trendData = useMemo(() => getMonthlyTrend(expenses, allocationsByMonth), [expenses, allocationsByMonth]);
  const weeklyTrendData = useMemo(() => getWeeklyTrend(expenses, 8), [expenses]);
  const currentMonthlySpent = useMemo(() => calculateTotalExpenses(currentMonthExpenses), [currentMonthExpenses]);

  const enrichedCategoryData = useMemo(() => {
    return categoryData.map((c) => ({
      ...c,
      percentage: currentMonthlySpent > 0 ? ((c.value / currentMonthlySpent) * 100).toFixed(0) : '0',
    }));
  }, [categoryData, currentMonthlySpent]);

  const hasAnyTrendData = useMemo(
    () => trendData.some((d) => d.available > 0 || d.expenses > 0),
    [trendData]
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-8">
      {/* Title Header */}
      <div className="pb-2 border-b border-border/25">
        <div className="flex items-center gap-2 mb-1.5">
          <Sparkles className="w-5 h-5 text-primary" />
          <motion.h1
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="text-3xl font-extrabold tracking-tight text-gradient"
          >
            Analytics & Insights
          </motion.h1>
        </div>
        <p className="text-muted-foreground font-medium text-sm md:text-base">
          Analyze category spending, available amount vs expenses, and weekly spending trends.
        </p>
      </div>

      {expenses.length === 0 && allocations.length === 0 ? (
        <div className="py-12">
          <EmptyState
            icon={PieIcon}
            title="No Analytics Data Yet"
            description="Log your first transactions or configure your monthly available amount to populate charts and trends."
            actionLabel="Go to Expenses"
            onAction={() => navigate('/expenses')}
          />
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Spending Category Pie Chart */}
            <div className="glass-card rounded-2xl p-6 md:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5 mb-2">
                  <div className="p-2 bg-primary/10 rounded-lg text-primary">
                    <PieIcon className="w-4 h-4" />
                  </div>
                  <h3 className="text-lg font-bold text-foreground">Spending by Category</h3>
                </div>
                <p className="text-xs text-muted-foreground font-medium mb-6">
                  Category share for {formatMonthLabel(currentMonthKey)}
                </p>
              </div>

              {enrichedCategoryData.length === 0 ? (
                <div className="py-8">
                  <EmptyState
                    icon={PieIcon}
                    title="No Spending This Month"
                    description={`You have not logged any expenses in ${formatMonthLabel(currentMonthKey)} yet.`}
                  />
                </div>
              ) : (
                <>
                  <div
                    ref={containerRef}
                    className="h-[290px] w-full flex items-center justify-center relative my-2"
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={enrichedCategoryData}
                          cx="50%"
                          cy="50%"
                          innerRadius={75}
                          outerRadius={105}
                          paddingAngle={3}
                          dataKey="value"
                        >
                          {enrichedCategoryData.map((entry, index) => (
                            <Cell
                              key={`cell-${index}`}
                              fill={entry.color}
                              className="outline-none cursor-pointer"
                              onMouseEnter={(e) => handleChartMouseMove(e, entry)}
                              onMouseMove={(e) => handleChartMouseMove(e, entry)}
                              onMouseLeave={() => setActiveSector(null)}
                            />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>

                    {activeSector && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${tooltipStyle.left}px`,
                          top: `${tooltipStyle.top}px`,
                          pointerEvents: 'none',
                          zIndex: 10,
                        }}
                        className="opaque-card p-3.5 rounded-xl text-xs min-w-[140px] shadow-lg"
                      >
                        <div className="flex items-center gap-2 mb-1.5 border-b border-border pb-1.5">
                          <span className={cn('w-2 h-2 rounded-full', CATEGORY_BG_CLASSES[activeSector.name] || 'bg-primary')} />
                          <span className="font-extrabold text-foreground">{activeSector.name}</span>
                        </div>
                        <div className="space-y-1 text-muted-foreground font-semibold">
                          <p className="flex justify-between gap-3">
                            <span>Amount:</span>
                            <span className="text-foreground font-extrabold">{formatINR(activeSector.value)}</span>
                          </p>
                          <p className="flex justify-between gap-3">
                            <span>Share:</span>
                            <span className="text-foreground font-extrabold">{activeSector.percentage}%</span>
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="absolute inset-0 flex items-center justify-center flex-col pointer-events-none text-center px-4">
                      <span className="text-2xl font-black text-foreground">{formatINR(currentMonthlySpent)}</span>
                      <span className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-widest mt-1">
                        Total Spent
                      </span>
                    </div>
                  </div>

                  <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-3 border-t border-border/20 pt-5">
                    {enrichedCategoryData.map((category) => (
                      <div
                        key={category.name}
                        className="flex items-center gap-2.5 bg-muted/20 border border-border/30 p-2 rounded-xl"
                      >
                        <div className={cn('w-3 h-3 rounded-md shrink-0', CATEGORY_BG_CLASSES[category.name] || 'bg-primary')} />
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-foreground truncate">{category.name}</p>
                          <p className="text-[10px] text-muted-foreground font-semibold mt-0.5">{category.percentage}%</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Available Amount vs Expenses Bar Chart */}
            <div className="glass-card rounded-2xl p-6 md:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2.5 mb-2">
                  <div className="p-2 bg-primary/10 rounded-lg text-primary">
                    <BarChart2 className="w-4 h-4" />
                  </div>
                  <h3 className="text-lg font-bold text-foreground">Available Amount vs Expenses</h3>
                </div>
                <p className="text-xs text-muted-foreground font-medium mb-6">
                  6-month comparison of monthly available funds and actual spending
                </p>
              </div>

              {!hasAnyTrendData ? (
                <div className="py-8">
                  <EmptyState
                    icon={BarChart2}
                    title="No Monthly History Yet"
                    description="Set your monthly available amount or log expenses to compare monthly trends."
                  />
                </div>
              ) : (
                <div className="h-[320px] w-full mt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendData} margin={{ top: 15, right: 0, left: -20, bottom: 0 }} barSize={14} barGap={4}>
                      <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" opacity={0.08} />
                      <XAxis dataKey="name" stroke="var(--muted-foreground)" fontSize={10} fontWeight={600} tickLine={false} axisLine={false} dy={8} />
                      <YAxis
                        stroke="var(--muted-foreground)"
                        fontSize={10}
                        fontWeight={600}
                        tickLine={false}
                        axisLine={false}
                        dx={-4}
                        tickFormatter={(v) => (v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`)}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--muted)', opacity: 0.1 }}
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            return (
                              <div className="bg-card border border-border p-3.5 rounded-xl shadow-lg text-xs min-w-[160px]">
                                <p className="text-[10px] font-black text-muted-foreground mb-2 uppercase tracking-wider border-b border-border pb-1.5">
                                  {label}
                                </p>
                                <div className="space-y-1.5">
                                  {payload.map((item, idx) => (
                                    <div key={idx} className="flex items-center justify-between gap-4">
                                      <div className="flex items-center gap-2">
                                        <span
                                          className={cn(
                                            'w-1.5 h-1.5 rounded-full',
                                            item.dataKey === 'available' ? 'bg-emerald-500' : 'bg-rose-500'
                                          )}
                                        />
                                        <span className="text-muted-foreground font-semibold">{item.name}</span>
                                      </div>
                                      <span className="font-extrabold text-foreground">{formatINR(Number(item.value))}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Legend
                        iconType="circle"
                        iconSize={6}
                        wrapperStyle={{ paddingTop: '20px', fontSize: '11px', fontWeight: 600, color: 'var(--foreground)' }}
                      />
                      <Bar dataKey="available" name="Available Amount" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expenses" name="Expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Weekly Spending Trends Chart */}
          <div className="glass-card rounded-2xl p-6 md:p-8">
            <div className="flex items-center gap-2.5 mb-2">
              <div className="p-2 bg-primary/10 rounded-lg text-primary">
                <TrendingUp className="w-4 h-4" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Weekly Spending Trends</h3>
            </div>
            <p className="text-xs text-muted-foreground font-medium mb-6">
              Total weekly spending over the last 8 weeks (Monday–Sunday)
            </p>

            {weeklyTrendData.every((w) => w.expenses === 0) ? (
              <div className="py-8">
                <EmptyState
                  icon={TrendingUp}
                  title="No Weekly Spending Recorded"
                  description="Expenses logged over the past 8 weeks will appear here as a weekly trend."
                />
              </div>
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={weeklyTrendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="weeklySpendGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" opacity={0.08} />
                    <XAxis dataKey="name" stroke="var(--muted-foreground)" fontSize={10} fontWeight={600} tickLine={false} axisLine={false} dy={8} />
                    <YAxis
                      stroke="var(--muted-foreground)"
                      fontSize={10}
                      fontWeight={600}
                      tickLine={false}
                      axisLine={false}
                      dx={-4}
                      tickFormatter={(v) => (v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`)}
                    />
                    <Tooltip
                      content={({ active, payload, label }) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          return (
                            <div className="bg-card border border-border p-3.5 rounded-xl shadow-lg text-xs min-w-[150px]">
                              <p className="text-[10px] font-black text-muted-foreground mb-2 uppercase tracking-wider border-b border-border pb-1.5">
                                Week of {label}
                              </p>
                              <div className="space-y-1">
                                <div className="flex justify-between gap-4">
                                  <span className="text-muted-foreground font-semibold">Spent:</span>
                                  <span className="font-extrabold text-foreground">{formatINR(data.expenses)}</span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span className="text-muted-foreground font-semibold">Transactions:</span>
                                  <span className="font-extrabold text-foreground">{data.count}</span>
                                </div>
                              </div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="expenses"
                      name="Weekly Spend"
                      stroke="#6366f1"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#weeklySpendGradient)"
                      activeDot={{ r: 4, strokeWidth: 1, stroke: 'var(--background)' }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
