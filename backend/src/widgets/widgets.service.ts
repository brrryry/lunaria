import { Inject, Injectable } from '@nestjs/common';
import { LunariaDb, userWidgets } from '@lunaria/db';
import { eq } from 'drizzle-orm';
import type { WidgetConfig } from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';

export const DEFAULT_DASHBOARD_WIDGETS: WidgetConfig[] = [
  {
    id: 'net_worth',
    type: 'net_worth',
    title: 'Net Worth Overview',
    size: 'full',
    order: 0,
    visible: true,
  },
  {
    id: 'cash_flow',
    type: 'cash_flow',
    title: 'Cash Flow',
    size: 'md',
    order: 1,
    visible: true,
  },
  {
    id: 'spending_summary',
    type: 'spending_summary',
    title: 'Spending Breakdown',
    size: 'md',
    order: 2,
    visible: true,
  },
  {
    id: 'investment_graph',
    type: 'investment_graph',
    title: 'Investments',
    size: 'md',
    order: 3,
    visible: true,
  },
  {
    id: 'recent_transactions',
    type: 'recent_transactions',
    title: 'Recent Activity',
    size: 'md',
    order: 4,
    visible: true,
  },
  {
    id: 'budget_progress',
    type: 'budget_progress',
    title: 'Budget Snapshot',
    size: 'md',
    order: 5,
    visible: true,
  },
  {
    id: 'recurring_expenses',
    type: 'recurring_expenses',
    title: 'Recurring & Bills',
    size: 'md',
    order: 6,
    visible: true,
  },
];

@Injectable()
export class WidgetsService {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async getLayout(userId: string): Promise<WidgetConfig[]> {
    const [existing] = await this.db
      .select()
      .from(userWidgets)
      .where(eq(userWidgets.userId, userId))
      .limit(1);

    if (!existing || !Array.isArray(existing.widgets) || existing.widgets.length === 0) {
      return DEFAULT_DASHBOARD_WIDGETS;
    }

    const existingIds = new Set(existing.widgets.map((w) => w.id));
    const missingDefaults = DEFAULT_DASHBOARD_WIDGETS.filter(
      (dw) => !existingIds.has(dw.id),
    );
    return [...existing.widgets, ...missingDefaults].sort((a, b) => a.order - b.order);
  }

  async saveLayout(userId: string, widgets: WidgetConfig[]): Promise<WidgetConfig[]> {
    const normalized = widgets.map((w, index) => ({
      ...w,
      order: index,
    }));

    await this.db
      .insert(userWidgets)
      .values({
        userId,
        widgets: normalized,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userWidgets.userId,
        set: {
          widgets: normalized,
          updatedAt: new Date(),
        },
      });

    return normalized;
  }

  async resetLayout(userId: string): Promise<WidgetConfig[]> {
    return this.saveLayout(userId, DEFAULT_DASHBOARD_WIDGETS);
  }
}

