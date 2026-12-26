// server.ts
import "dotenv/config";
import crypto6 from "node:crypto";
import express from "express";
import fs3 from "node:fs";
import path3 from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

// server/db.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// src/data/aiSeedData.ts
var DEFAULT_PERMISSION_POLICY = {
  read: "auto",
  analyze: "auto",
  draft: "auto",
  write: "approval",
  workflow: "approval",
  external_message: "approval",
  sensitive: "approval"
};
var DEFAULT_WORKFLOW_RULES = [
  {
    id: "wf-deal-inactive",
    name: "\u041A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u0437\u0430\u0432\u0438\u0441\u0448\u0438\u0445 \u0441\u0434\u0435\u043B\u043E\u043A",
    description: "\u041E\u0442\u0441\u043B\u0435\u0436\u0438\u0432\u0430\u0435\u0442 \u0441\u0434\u0435\u043B\u043A\u0438 \u0431\u0435\u0437 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0439 \u0431\u043E\u043B\u0435\u0435 5 \u0434\u043D\u0435\u0439 \u0438 \u043F\u0440\u0435\u0434\u043B\u0430\u0433\u0430\u0435\u0442 \u0437\u0430\u0434\u0430\u0447\u0443 \u043C\u0435\u043D\u0435\u0434\u0436\u0435\u0440\u0443.",
    trigger: "deal_inactivity",
    enabled: true,
    permissionLevel: "write",
    actionType: "create_task",
    actionSummary: "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0437\u0430\u0434\u0430\u0447\u0443 \u043D\u0430 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0430\u043A\u0442 \u0441 \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u043C",
    autoRunLowRisk: false,
    executionCount: 1,
    lastTriggeredAt: "2026-12-23T09:00:00Z"
  },
  {
    id: "wf-prod-delay",
    name: "\u042D\u0441\u043A\u0430\u043B\u0430\u0446\u0438\u044F \u0437\u0430\u0434\u0435\u0440\u0436\u0435\u043A \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430",
    description: "\u041F\u0440\u0438 \u0440\u0438\u0441\u043A\u0435 \u0441\u0440\u044B\u0432\u0430 \u0441\u0440\u043E\u043A\u0430 \u0446\u0435\u0445\u0430 \u0441\u0432\u044F\u0437\u044B\u0432\u0430\u0435\u0442 \u0437\u0430\u043A\u0430\u0437, \u043A\u043B\u0438\u0435\u043D\u0442\u0430, \u043F\u043B\u0430\u0442\u0435\u0436\u0438 \u0438 \u043F\u0440\u0435\u0434\u043B\u0430\u0433\u0430\u0435\u0442 \u0437\u0430\u0434\u0430\u0447\u0443 \u043D\u0430\u0447\u0430\u043B\u044C\u043D\u0438\u043A\u0443 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430.",
    trigger: "production_delay",
    enabled: true,
    permissionLevel: "write",
    actionType: "create_task",
    actionSummary: "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0437\u0430\u0434\u0430\u0447\u0443 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044F \u043A\u0440\u0438\u0442\u0438\u0447\u0435\u0441\u043A\u043E\u0433\u043E \u044D\u0442\u0430\u043F\u0430 \u0438 \u0443\u0432\u0435\u0434\u043E\u043C\u0438\u0442\u044C \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0433\u043E",
    autoRunLowRisk: false,
    executionCount: 1,
    lastTriggeredAt: "2026-12-23T11:10:00Z"
  },
  {
    id: "wf-payment-overdue",
    name: "\u041A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u043E\u0436\u0438\u0434\u0430\u0435\u043C\u044B\u0445 \u043E\u043F\u043B\u0430\u0442",
    description: "\u0420\u0435\u0430\u0433\u0438\u0440\u0443\u0435\u0442 \u043D\u0430 \u043D\u0435\u043E\u043F\u043B\u0430\u0447\u0435\u043D\u043D\u044B\u0435 \u043F\u043B\u0430\u043D\u043E\u0432\u044B\u0435 \u043F\u043E\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u044F \u0438 \u0437\u0430\u043A\u0430\u0437\u044B \u0441 \u043E\u0436\u0438\u0434\u0430\u044E\u0449\u0438\u043C \u0430\u0432\u0430\u043D\u0441\u043E\u043C.",
    trigger: "payment_overdue",
    enabled: true,
    permissionLevel: "sensitive",
    actionType: "flag_risk",
    actionSummary: "\u0417\u0430\u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0444\u0438\u043D\u0430\u043D\u0441\u043E\u0432\u044B\u0439 \u0440\u0438\u0441\u043A \u0438 \u0437\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435 \u044D\u0441\u043A\u0430\u043B\u0430\u0446\u0438\u0438",
    autoRunLowRisk: false,
    executionCount: 0
  },
  {
    id: "wf-new-msg",
    name: "\u041F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0430 \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A\u043E\u0432 \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C",
    description: "\u0410\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u0442 \u0432\u0445\u043E\u0434\u044F\u0449\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435, \u043D\u0430\u0445\u043E\u0434\u0438\u0442 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0443 \u043A\u043B\u0438\u0435\u043D\u0442\u0430 \u0438 \u0433\u043E\u0442\u043E\u0432\u0438\u0442 \u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u043D\u044B\u0439 \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u043E\u0442\u0432\u0435\u0442\u0430.",
    trigger: "new_message",
    enabled: true,
    permissionLevel: "draft",
    actionType: "draft_reply",
    actionSummary: "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u043E\u0442\u0432\u0435\u0442\u0430 (\u0431\u0435\u0437 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438 \u0432\u043E \u0432\u043D\u0435\u0448\u043D\u0438\u0439 \u043A\u0430\u043D\u0430\u043B)",
    autoRunLowRisk: true,
    executionCount: 1,
    lastTriggeredAt: "2026-12-23T10:15:00Z"
  },
  {
    id: "wf-complaint",
    name: "\u042D\u0441\u043A\u0430\u043B\u0430\u0446\u0438\u044F \u0436\u0430\u043B\u043E\u0431 \u0438 \u0441\u043B\u043E\u0436\u043D\u044B\u0445 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0439",
    description: "\u041B\u044E\u0431\u0430\u044F \u0436\u0430\u043B\u043E\u0431\u0430 \u0438\u043B\u0438 \u0441\u043F\u043E\u0440\u043D\u0430\u044F \u0441\u0438\u0442\u0443\u0430\u0446\u0438\u044F \u043D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u043E \u043F\u0435\u0440\u0435\u0434\u0430\u0451\u0442\u0441\u044F \u043D\u0430 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435 \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u043C\u0443 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0443.",
    trigger: "customer_complaint",
    enabled: true,
    permissionLevel: "external_message",
    actionType: "create_task",
    actionSummary: "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0432\u044B\u0441\u043E\u043A\u043E\u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u043D\u0443\u044E \u0437\u0430\u0434\u0430\u0447\u0443 \u0440\u0430\u0437\u0431\u043E\u0440\u0430 \u0436\u0430\u043B\u043E\u0431\u044B",
    autoRunLowRisk: false,
    executionCount: 0
  },
  {
    id: "wf-task-overdue",
    name: "\u0421\u0438\u0433\u043D\u0430\u043B \u043F\u043E \u043F\u0440\u043E\u0441\u0440\u043E\u0447\u0435\u043D\u043D\u044B\u043C \u0437\u0430\u0434\u0430\u0447\u0430\u043C",
    description: "\u0424\u0438\u043A\u0441\u0438\u0440\u0443\u0435\u0442 \u043F\u0440\u043E\u0441\u0440\u043E\u0447\u0435\u043D\u043D\u044B\u0435 \u0437\u0430\u0434\u0430\u0447\u0438, \u043E\u0441\u043E\u0431\u0435\u043D\u043D\u043E \u0432\u043B\u0438\u044F\u044E\u0449\u0438\u0435 \u043D\u0430 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E \u0438 \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438.",
    trigger: "task_overdue",
    enabled: true,
    permissionLevel: "workflow",
    actionType: "flag_risk",
    actionSummary: "\u0417\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u044C \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435 \u043D\u0430 \u043F\u0435\u0440\u0435\u0440\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u0435\u043D\u0438\u0435 \u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u0430",
    autoRunLowRisk: false,
    executionCount: 0
  }
];
function createSeedAiState() {
  return {
    communicationMode: "approval_required",
    permissions: { ...DEFAULT_PERMISSION_POLICY },
    workflowRules: DEFAULT_WORKFLOW_RULES.map((r) => ({ ...r })),
    events: [
      {
        id: "evt-1",
        type: "production_delay",
        timestamp: "2026-12-23T11:10:00Z",
        title: "\u0412\u044B\u0441\u043E\u043A\u0438\u0439 \u0440\u0438\u0441\u043A \u0441\u0440\u044B\u0432\u0430 \u043F\u043E \u041F\u0420-402 (\u0417\u041A-2026-105)",
        description: "\u0417\u0430\u0434\u0430\u043D\u0438\u0435 \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u043D\u0430 \u044D\u0442\u0430\u043F\u0435 \u041E\u0422\u041A (90%), \u0441\u0440\u043E\u043A 28.12.2026, \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u0438\u043D\u0436\u0435\u043D\u0435\u0440 \u0432 \u043E\u0442\u043F\u0443\u0441\u043A\u0435.",
        severity: "warning",
        moduleId: "production",
        entityId: "prdjob-2",
        responsibleEmployeeId: "emp-3",
        processed: true,
        source: "demo_event"
      },
      {
        id: "evt-2",
        type: "new_message",
        timestamp: "2026-12-23T10:15:00Z",
        title: "\u0412\u0445\u043E\u0434\u044F\u0449\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A",
        description: "\u0421\u0435\u0440\u0433\u0435\u0439 \u041F\u0430\u043D\u043E\u0432 \u0437\u0430\u043F\u0440\u043E\u0441\u0438\u043B \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u044B\u0439 \u0441\u0442\u0430\u0442\u0443\u0441 \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0438 \u0438 \u0434\u0430\u0442\u0443 \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438 \u043F\u0435\u0440\u0432\u043E\u0439 \u043F\u0430\u0440\u0442\u0438\u0438 \u0417\u041A-2026-104.",
        severity: "info",
        moduleId: "clients",
        entityId: "cli-1",
        responsibleEmployeeId: "emp-1",
        processed: true,
        source: "demo_event"
      },
      {
        id: "evt-3",
        type: "deal_inactivity",
        timestamp: "2026-12-22T09:00:00Z",
        title: "\u0421\u0434\u0435\u043B\u043A\u0430 \u0431\u0435\u0437 \u0434\u0432\u0438\u0436\u0435\u043D\u0438\u044F: \u0410\u0440\u0445\u0438\u0432\u043D\u044B\u0435 \u0441\u0435\u043A\u0446\u0438\u0438 \u0434\u043B\u044F \u0444\u0430\u0440\u043C\u0441\u043A\u043B\u0430\u0434\u0430",
        description: "\u041A\u043B\u0438\u0435\u043D\u0442 \u041C\u0435\u0434\u041A\u043E\u043C\u043F\u043B\u0435\u043A\u0441 \u041F\u043B\u044E\u0441 \u043E\u0436\u0438\u0434\u0430\u0435\u0442 \u0443\u0442\u043E\u0447\u043D\u0435\u043D\u0438\u044F \u0441\u0435\u0440\u0442\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0438 \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F \u0441 19 \u0434\u0435\u043A\u0430\u0431\u0440\u044F.",
        severity: "warning",
        moduleId: "sales",
        entityId: "deal-5",
        responsibleEmployeeId: "emp-2",
        processed: true,
        source: "demo_event"
      }
    ],
    approvals: [
      {
        id: "apr-1",
        createdAt: "2026-12-23T11:12:00Z",
        updatedAt: "2026-12-23T11:12:00Z",
        source: "workflow",
        trigger: "production_delay \xB7 \u041F\u0420-402",
        actionType: "create_task",
        permissionLevel: "write",
        title: "\u041D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0434\u0443\u0431\u043B\u0451\u0440\u0430 \u041E\u0422\u041A \u0434\u043B\u044F \u0437\u0430\u043A\u0430\u0437\u0430 \u0417\u041A-2026-105",
        description: "\u0418\u043D\u0436\u0435\u043D\u0435\u0440 \u041E\u0422\u041A \u0415\u043B\u0435\u043D\u0430 \u041A\u0438\u0441\u0435\u043B\u0451\u0432\u0430 \u0432 \u043E\u0442\u043F\u0443\u0441\u043A\u0435, \u0430 \u0437\u0430\u043A\u0430\u0437 \u0417\u041A-2026-105 (905 000 \u20BD, \u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E \u0423\u0440\u0430\u043B) \u0433\u043E\u0442\u043E\u0432 \u043D\u0430 90% \u0441\u043E \u0441\u0440\u043E\u043A\u043E\u043C 28 \u0434\u0435\u043A\u0430\u0431\u0440\u044F.",
        reasoning: "\u0421\u0432\u044F\u0437\u043A\u0430 \xAB\u0417\u0430\u043A\u0430\u0437 \u0417\u041A-2026-105 \u2192 \u041F\u0420-402 \u2192 \u0415\u043B\u0435\u043D\u0430 \u041A\u0438\u0441\u0435\u043B\u0451\u0432\u0430 (\u0432 \u043E\u0442\u043F\u0443\u0441\u043A\u0435)\xBB \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u0442 \u0440\u0438\u0441\u043A \u0437\u0430\u0434\u0435\u0440\u0436\u043A\u0438 \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438 \u043E\u043F\u043B\u0430\u0447\u0435\u043D\u043D\u043E\u0433\u043E \u0437\u0430\u043A\u0430\u0437\u0430.",
        moduleId: "tasks",
        targetEntityId: "ord-2",
        payload: {
          title: "\u041F\u0440\u043E\u0432\u0435\u0441\u0442\u0438 \u0444\u0438\u043D\u0430\u043B\u044C\u043D\u0443\u044E \u043F\u0440\u0438\u0451\u043C\u043A\u0443 \u041E\u0422\u041A \u043F\u043E \u041F\u0420-402 (\u0437\u0430\u043C\u0435\u043D\u0430 \u0438\u043D\u0436\u0435\u043D\u0435\u0440\u0430)",
          priority: "high",
          assigneeId: "emp-3"
        },
        status: "pending"
      },
      {
        id: "apr-2",
        createdAt: "2026-12-23T10:18:00Z",
        updatedAt: "2026-12-23T10:18:00Z",
        source: "communication",
        trigger: "new_message \xB7 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A",
        actionType: "draft_reply",
        permissionLevel: "external_message",
        title: "\u0421\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u0442\u044C \u043E\u0442\u0432\u0435\u0442 \u043A\u043B\u0438\u0435\u043D\u0442\u0443 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A \u043F\u043E \u0417\u041A-2026-104",
        description: "\u041F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043B\u0435\u043D \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u0441\u0442\u0430\u0442\u0443\u0441\u0430 \u0441\u0431\u043E\u0440\u043A\u0438 \u041F\u0420-401 (62%). \u0412\u043D\u0435\u0448\u043D\u0438\u0439 Email-\u043A\u0430\u043D\u0430\u043B \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D \u2014 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442 \u043E\u0442\u0432\u0435\u0442 \u0432 \u0438\u0441\u0442\u043E\u0440\u0438\u0438 CRM.",
        reasoning: "\u041E\u043F\u0440\u0435\u0434\u0435\u043B\u0451\u043D \u0437\u0430\u043F\u0440\u043E\u0441 \u0441\u0442\u0430\u0442\u0443\u0441\u0430 \u043E\u043F\u043B\u0430\u0447\u0435\u043D\u043D\u043E\u0433\u043E \u0437\u0430\u043A\u0430\u0437\u0430 (\u0430\u0432\u0430\u043D\u0441 987 000 \u20BD \u043F\u043E\u0441\u0442\u0443\u043F\u0438\u043B 16.12). \u0414\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u044B \u043F\u043E \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u043C\u0443 \u0437\u0430\u0434\u0430\u043D\u0438\u044E \u041F\u0420-401.",
        moduleId: "clients",
        targetEntityId: "cli-1",
        payload: {
          conversationId: "conv-1",
          draftReply: "\u0421\u0435\u0440\u0433\u0435\u0439, \u0434\u043E\u0431\u0440\u044B\u0439 \u0434\u0435\u043D\u044C! \u041F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104 \u043C\u0435\u0442\u0430\u043B\u043B \u0440\u0430\u0441\u043A\u0440\u043E\u0435\u043D, \u0437\u0430\u0434\u0430\u043D\u0438\u0435 \u041F\u0420-401 \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u043D\u0430 \u044D\u0442\u0430\u043F\u0435 \u0441\u0431\u043E\u0440\u043A\u0438 (\u0433\u043E\u0442\u043E\u0432\u043D\u043E\u0441\u0442\u044C 62%). \u041E\u0440\u0438\u0435\u043D\u0442\u0438\u0440\u043E\u0432\u043E\u0447\u043D\u0430\u044F \u0441\u0434\u0430\u0447\u0430 \u0438\u0437 \u0446\u0435\u0445\u0430 \u2014 8 \u044F\u043D\u0432\u0430\u0440\u044F, \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E \u0433\u0440\u0430\u0444\u0438\u043A\u0443 \u0434\u043E 15 \u044F\u043D\u0432\u0430\u0440\u044F. \u041A\u0430\u043A \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u0430\u0440\u0442\u0438\u044F \u043F\u0435\u0440\u0435\u0439\u0434\u0451\u0442 \u0432 \u043C\u0430\u043B\u044F\u0440\u043D\u0443\u044E \u043A\u0430\u043C\u0435\u0440\u0443, \u0441\u0440\u0430\u0437\u0443 \u043D\u0430\u043F\u0440\u0430\u0432\u0438\u043C \u0444\u043E\u0442\u043E\u043E\u0442\u0447\u0451\u0442."
        },
        status: "pending"
      }
    ],
    agentAuditLog: [
      {
        id: "a-aud-1",
        timestamp: "2026-12-23T11:12:00Z",
        trigger: "production_delay \xB7 \u041F\u0420-402",
        contextSummary: "\u0417\u0430\u043A\u0430\u0437 \u0417\u041A-2026-105 (\u043E\u043F\u043B\u0430\u0447\u0435\u043D 905 000 \u20BD), \u0437\u0430\u0434\u0430\u043D\u0438\u0435 \u041F\u0420-402 (\u044D\u0442\u0430\u043F \u041E\u0422\u041A, 90%), \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u0432 \u043E\u0442\u043F\u0443\u0441\u043A\u0435.",
        reasoningSummary: "\u041E\u0431\u043D\u0430\u0440\u0443\u0436\u0435\u043D\u043E \u043F\u0435\u0440\u0435\u0441\u0435\u0447\u0435\u043D\u0438\u0435 \u0441\u0440\u043E\u043A\u0430 \u0441\u0434\u0430\u0447\u0438 (28.12) \u0441 \u043E\u0442\u043F\u0443\u0441\u043A\u043E\u043C \u0438\u043D\u0436\u0435\u043D\u0435\u0440\u0430 \u041E\u0422\u041A. \u0417\u0430\u043F\u0440\u043E\u0448\u0435\u043D\u043E \u0447\u0435\u043B\u043E\u0432\u0435\u0447\u0435\u0441\u043A\u043E\u0435 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435 \u043D\u0430 \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u0435 \u0437\u0430\u0434\u0430\u0447\u0438 \u0437\u0430\u043C\u0435\u0449\u0435\u043D\u0438\u044F.",
        actionPerformed: "\u0417\u0430\u043F\u0440\u043E\u0441 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F: \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0437\u0430\u0434\u0430\u0447\u0443 \u0432\u044B\u0441\u043E\u043A\u043E\u0433\u043E \u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u0430",
        executionResult: "\u041E\u0436\u0438\u0434\u0430\u0435\u0442 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0438\u0442\u0435\u043B\u044F",
        approvalStatus: "pending",
        permissionLevel: "write",
        moduleId: "production",
        entityId: "prdjob-2"
      },
      {
        id: "a-aud-2",
        timestamp: "2026-12-23T10:18:00Z",
        trigger: "new_message \xB7 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A",
        contextSummary: "\u0412\u0445\u043E\u0434\u044F\u0449\u0435\u0435 \u0434\u0435\u043C\u043E-\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442 \u0421\u0435\u0440\u0433\u0435\u044F \u041F\u0430\u043D\u043E\u0432\u0430 (cli-1), \u0437\u0430\u043A\u0430\u0437 \u0417\u041A-2026-104, \u041F\u0420-401 (62%).",
        reasoningSummary: "\u041F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043B\u0435\u043D \u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u043D\u044B\u0439 \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u043F\u043E \u0444\u0430\u043A\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u043C \u0434\u0430\u043D\u043D\u044B\u043C \u0446\u0435\u0445\u0430 \u0438 \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u044B.",
        actionPerformed: "\u0421\u043E\u0437\u0434\u0430\u043D \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u043E\u0442\u0432\u0435\u0442\u0430 (\u0431\u0435\u0437 \u0432\u043D\u0435\u0448\u043D\u0435\u0439 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438)",
        executionResult: "\u041F\u0435\u0440\u0435\u0434\u0430\u043D \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439",
        approvalStatus: "pending",
        permissionLevel: "external_message",
        moduleId: "clients",
        entityId: "cli-1"
      }
    ],
    conversations: [
      {
        id: "conv-1",
        clientId: "cli-1",
        channel: "email",
        subject: "\u0421\u0442\u0430\u0442\u0443\u0441 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104",
        isDemoData: true,
        status: "waiting_approval",
        assignedEmployeeId: "emp-1",
        updatedAt: "2026-12-23T10:15:00Z",
        messages: [
          {
            id: "msg-1",
            direction: "inbound",
            channel: "email",
            authorName: "\u0421\u0435\u0440\u0433\u0435\u0439 \u041F\u0430\u043D\u043E\u0432 (\u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A)",
            text: "\u0414\u043E\u0431\u0440\u044B\u0439 \u0434\u0435\u043D\u044C! \u041F\u043E\u0434\u0441\u043A\u0430\u0436\u0438\u0442\u0435, \u043D\u0430 \u043A\u0430\u043A\u043E\u043C \u044D\u0442\u0430\u043F\u0435 \u0441\u0435\u0439\u0447\u0430\u0441 \u043D\u0430\u0448\u0438 8 \u0441\u0435\u043A\u0446\u0438\u0439 VG-200 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104 \u0438 \u0443\u0441\u043F\u0435\u0432\u0430\u0435\u0442\u0435 \u043B\u0438 \u043A 15 \u044F\u043D\u0432\u0430\u0440\u044F?",
            timestamp: "2026-12-23T10:15:00Z",
            aiIntent: "\u0417\u0430\u043F\u0440\u043E\u0441 \u0441\u0442\u0430\u0442\u0443\u0441\u0430 \u0437\u0430\u043A\u0430\u0437\u0430",
            aiUrgency: "medium",
            aiSentiment: "neutral",
            status: "draft_ready"
          },
          {
            id: "msg-2",
            direction: "outbound_draft",
            channel: "email",
            authorName: "Company AI (\u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A)",
            text: "\u0421\u0435\u0440\u0433\u0435\u0439, \u0434\u043E\u0431\u0440\u044B\u0439 \u0434\u0435\u043D\u044C! \u041F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104 \u043C\u0435\u0442\u0430\u043B\u043B \u0440\u0430\u0441\u043A\u0440\u043E\u0435\u043D, \u0437\u0430\u0434\u0430\u043D\u0438\u0435 \u041F\u0420-401 \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u043D\u0430 \u044D\u0442\u0430\u043F\u0435 \u0441\u0431\u043E\u0440\u043A\u0438 (\u0433\u043E\u0442\u043E\u0432\u043D\u043E\u0441\u0442\u044C 62%). \u041E\u0440\u0438\u0435\u043D\u0442\u0438\u0440\u043E\u0432\u043E\u0447\u043D\u0430\u044F \u0441\u0434\u0430\u0447\u0430 \u0438\u0437 \u0446\u0435\u0445\u0430 \u2014 8 \u044F\u043D\u0432\u0430\u0440\u044F, \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E \u0433\u0440\u0430\u0444\u0438\u043A\u0443 \u0434\u043E 15 \u044F\u043D\u0432\u0430\u0440\u044F. \u041A\u0430\u043A \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u0430\u0440\u0442\u0438\u044F \u043F\u0435\u0440\u0435\u0439\u0434\u0451\u0442 \u0432 \u043C\u0430\u043B\u044F\u0440\u043D\u0443\u044E \u043A\u0430\u043C\u0435\u0440\u0443, \u0441\u0440\u0430\u0437\u0443 \u043D\u0430\u043F\u0440\u0430\u0432\u0438\u043C \u0444\u043E\u0442\u043E\u043E\u0442\u0447\u0451\u0442.",
            timestamp: "2026-12-23T10:18:00Z",
            aiReasoning: "\u0421\u0432\u044F\u0437\u0430\u043D\u044B \u0437\u0430\u043F\u0438\u0441\u0438 cli-1 \u2192 ord-1 \u2192 prdjob-1 (62%) \u2192 fin-7 (\u0430\u0432\u0430\u043D\u0441 987 000 \u20BD).",
            status: "draft_ready"
          }
        ]
      },
      {
        id: "conv-2",
        clientId: "cli-4",
        channel: "telegram",
        subject: "\u0421\u0435\u0440\u0442\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u044F \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F \u043D\u0435\u0440\u0436\u0430\u0432\u0435\u044E\u0449\u0438\u0445 \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u0435\u0439",
        isDemoData: true,
        status: "open",
        assignedEmployeeId: "emp-2",
        updatedAt: "2026-12-22T14:40:00Z",
        messages: [
          {
            id: "msg-3",
            direction: "inbound",
            channel: "telegram",
            authorName: "\u041E\u043B\u044C\u0433\u0430 \u0411\u0435\u043B\u043E\u0432\u0430 (\u041C\u0435\u0434\u041A\u043E\u043C\u043F\u043B\u0435\u043A\u0441 \u041F\u043B\u044E\u0441)",
            text: "\u0417\u0434\u0440\u0430\u0432\u0441\u0442\u0432\u0443\u0439\u0442\u0435! \u041C\u044B \u0436\u0434\u0451\u043C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435, \u043F\u043E\u0434\u0445\u043E\u0434\u0438\u0442 \u043B\u0438 \u0432\u0430\u0448\u0435 \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u0435 \u0434\u043B\u044F \u0444\u0430\u0440\u043C\u0441\u043A\u043B\u0430\u0434\u0430 \u0438 \u043A\u0430\u043A\u0438\u0435 \u0441\u0440\u043E\u043A\u0438 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430 \u043F\u043E\u0434 \u0437\u0430\u043A\u0430\u0437?",
            timestamp: "2026-12-22T14:40:00Z",
            status: "unanswered"
          }
        ]
      },
      {
        id: "conv-3",
        clientId: "cli-5",
        channel: "email",
        subject: "\u0421\u0447\u0451\u0442 \u043D\u0430 \u0430\u0432\u0430\u043D\u0441 \u043F\u043E \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043D\u043E\u0439 \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C\u0435 \u0417\u041A-2026-107",
        isDemoData: true,
        status: "open",
        assignedEmployeeId: "emp-1",
        updatedAt: "2026-12-23T13:05:00Z",
        messages: [
          {
            id: "msg-4",
            direction: "inbound",
            channel: "email",
            authorName: "\u041D\u0438\u043A\u043E\u043B\u0430\u0439 \u0414\u0435\u043D\u0438\u0441\u043E\u0432 (\u0411\u0430\u043B\u0442\u041F\u043E\u0440\u0442 \u0422\u0435\u0440\u043C\u0438\u043D\u0430\u043B)",
            text: "\u041A\u043E\u043B\u043B\u0435\u0433\u0438, \u043F\u043E\u043B\u0443\u0447\u0438\u043B\u0438 \u0441\u0447\u0451\u0442 \u0421\u0427-2026/219 \u043D\u0430 542 500 \u20BD. \u041C\u043E\u0436\u043D\u043E \u043B\u0438 \u0440\u0430\u0437\u0431\u0438\u0442\u044C \u0430\u0432\u0430\u043D\u0441 \u043D\u0430 \u0434\u0432\u0430 \u043F\u043B\u0430\u0442\u0435\u0436\u0430 \u0438\u043B\u0438 \u0437\u0430\u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0446\u0435\u043D\u0443 \u043C\u0435\u0442\u0430\u043B\u043B\u0430 \u043D\u0430 3 \u043D\u0435\u0434\u0435\u043B\u0438?",
            timestamp: "2026-12-23T13:05:00Z",
            status: "unanswered"
          }
        ]
      }
    ],
    chatHistory: []
  };
}

// src/data/seedData.ts
var DEFAULT_MODULES = [
  {
    id: "company",
    name: "\u041A\u043E\u043C\u043F\u0430\u043D\u0438\u044F",
    shortName: "\u041A\u043E\u043C\u043F\u0430\u043D\u0438\u044F",
    description: "\u0426\u0435\u043D\u0442\u0440\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0443\u0440 \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F: \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0430, \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0435 \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0435\u043B\u0438 \u0438 \u0441\u0432\u044F\u0437\u044C \u0432\u0441\u0435\u0445 \u043F\u043E\u0434\u0440\u0430\u0437\u0434\u0435\u043B\u0435\u043D\u0438\u0439.",
    icon: "building",
    accent: "#3B82F6",
    x: 685,
    y: 390,
    isCore: true,
    category: "core"
  },
  {
    id: "marketing",
    name: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
    shortName: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
    description: "\u0418\u0441\u0442\u043E\u0447\u043D\u0438\u043A\u0438 \u043B\u0438\u0434\u043E\u0432, \u0440\u0435\u043A\u043B\u0430\u043C\u043D\u044B\u0435 \u043A\u0430\u043D\u0430\u043B\u044B, \u0431\u044E\u0434\u0436\u0435\u0442\u044B, \u0437\u0430\u044F\u0432\u043A\u0438 \u0438 \u043A\u043E\u043D\u0432\u0435\u0440\u0441\u0438\u044F \u0432 \u0441\u0434\u0435\u043B\u043A\u0438.",
    icon: "megaphone",
    accent: "#8B5CF6",
    x: 80,
    y: 120,
    isCore: true,
    category: "growth"
  },
  {
    id: "sales",
    name: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
    shortName: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
    description: "\u0412\u043E\u0440\u043E\u043D\u043A\u0430 \u0441\u0434\u0435\u043B\u043E\u043A, \u044D\u0442\u0430\u043F\u044B \u043F\u0435\u0440\u0435\u0433\u043E\u0432\u043E\u0440\u043E\u0432, \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u043C\u0435\u043D\u0435\u0434\u0436\u0435\u0440\u044B \u0438 \u043F\u0440\u043E\u0433\u043D\u043E\u0437 \u0432\u044B\u0440\u0443\u0447\u043A\u0438.",
    icon: "trending-up",
    accent: "#3B82F6",
    x: 395,
    y: 80,
    isCore: true,
    category: "growth"
  },
  {
    id: "clients",
    name: "\u041A\u043B\u0438\u0435\u043D\u0442\u044B",
    shortName: "\u041A\u043B\u0438\u0435\u043D\u0442\u044B",
    description: "\u0415\u0434\u0438\u043D\u0430\u044F \u0431\u0430\u0437\u0430 \u0437\u0430\u043A\u0430\u0437\u0447\u0438\u043A\u043E\u0432, \u043A\u043E\u043D\u0442\u0430\u043A\u0442\u044B, \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u043A\u043E\u043C\u043C\u0443\u043D\u0438\u043A\u0430\u0446\u0438\u0439 \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u0435 \u0441\u0434\u0435\u043B\u043A\u0438 \u0441 \u0437\u0430\u043A\u0430\u0437\u0430\u043C\u0438.",
    icon: "users",
    accent: "#06B6D4",
    x: 720,
    y: 75,
    isCore: true,
    category: "growth"
  },
  {
    id: "products",
    name: "\u041F\u0440\u043E\u0434\u0443\u043A\u0442\u044B \u0438 \u0443\u0441\u043B\u0443\u0433\u0438",
    shortName: "\u041F\u0440\u043E\u0434\u0443\u043A\u0442\u044B",
    description: "\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u044F \u0438 \u0441\u0435\u0440\u0432\u0438\u0441\u043D\u044B\u0445 \u043F\u0430\u043A\u0435\u0442\u043E\u0432, \u043E\u0442\u043F\u0443\u0441\u043A\u043D\u0430\u044F \u0446\u0435\u043D\u0430, \u0441\u0435\u0431\u0435\u0441\u0442\u043E\u0438\u043C\u043E\u0441\u0442\u044C \u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u044C.",
    icon: "package",
    accent: "#14B8A6",
    x: 1055,
    y: 115,
    isCore: true,
    category: "operations"
  },
  {
    id: "orders",
    name: "\u0417\u0430\u043A\u0430\u0437\u044B",
    shortName: "\u0417\u0430\u043A\u0430\u0437\u044B",
    description: "\u041E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u043D\u044B\u0435 \u0437\u0430\u043A\u0430\u0437\u044B \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u0432, \u0441\u043E\u0441\u0442\u0430\u0432 \u043F\u043E\u0437\u0438\u0446\u0438\u0439, \u0438\u0442\u043E\u0433\u043E\u0432\u044B\u0435 \u0441\u0443\u043C\u043C\u044B, \u0441\u0440\u043E\u043A\u0438 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u044B \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438.",
    icon: "shopping-cart",
    accent: "#0EA5E9",
    x: 1165,
    y: 400,
    isCore: true,
    category: "operations"
  },
  {
    id: "production",
    name: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
    shortName: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
    description: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u0437\u0430\u0434\u0430\u043D\u0438\u044F \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0430\u043C, \u044D\u0442\u0430\u043F\u044B \u0441\u0431\u043E\u0440\u043A\u0438, \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u0430 \u0438 \u0441\u043E\u0431\u043B\u044E\u0434\u0435\u043D\u0438\u0435 \u0441\u0440\u043E\u043A\u043E\u0432.",
    icon: "factory",
    accent: "#F59E0B",
    x: 1055,
    y: 685,
    isCore: true,
    category: "operations"
  },
  {
    id: "finance",
    name: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
    shortName: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
    description: "\u0423\u0447\u0451\u0442 \u0434\u043E\u0445\u043E\u0434\u043E\u0432, \u0440\u0430\u0441\u0445\u043E\u0434\u043E\u0432 \u0438 \u043F\u0440\u0438\u0431\u044B\u043B\u0438, \u043F\u043B\u0430\u043D\u043E\u0432\u044B\u0435 \u0438 \u0444\u0430\u043A\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 \u0441 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u043E\u0439 \u043A \u0437\u0430\u043A\u0430\u0437\u0430\u043C.",
    icon: "wallet",
    accent: "#10B981",
    x: 715,
    y: 720,
    isCore: true,
    category: "finance"
  },
  {
    id: "analytics",
    name: "\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430",
    shortName: "\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430",
    description: "\u0421\u0432\u043E\u0434\u043D\u044B\u0435 \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0435\u043B\u0438 \u044D\u0444\u0444\u0435\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438, \u0434\u0438\u043D\u0430\u043C\u0438\u043A\u0430 P&L, \u043A\u043E\u043D\u0432\u0435\u0440\u0441\u0438\u044F \u0432\u043E\u0440\u043E\u043D\u043A\u0438 \u0438 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430.",
    icon: "bar-chart-3",
    accent: "#38BDF8",
    x: 385,
    y: 715,
    isCore: true,
    category: "analytics"
  },
  {
    id: "documents",
    name: "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B",
    shortName: "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B",
    description: "\u0420\u0435\u0435\u0441\u0442\u0440 \u0434\u043E\u0433\u043E\u0432\u043E\u0440\u043E\u0432, \u0441\u043F\u0435\u0446\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0439, \u0441\u0447\u0435\u0442\u043E\u0432 \u0438 \u0430\u043A\u0442\u043E\u0432 \u0441 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u043E\u0439 \u043A \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C \u0438 \u0437\u0430\u043A\u0430\u0437\u0430\u043C.",
    icon: "file-text",
    accent: "#94A3B8",
    x: 90,
    y: 665,
    isCore: true,
    category: "support"
  },
  {
    id: "tasks",
    name: "\u0417\u0430\u0434\u0430\u0447\u0438 \u0438 \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u044B",
    shortName: "\u0417\u0430\u0434\u0430\u0447\u0438",
    description: "\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0435 \u0437\u0430\u0434\u0430\u0447\u0438 \u043F\u043E\u0434\u0440\u0430\u0437\u0434\u0435\u043B\u0435\u043D\u0438\u0439, \u0441\u0442\u0430\u0442\u0443\u0441\u044B, \u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u044B, \u0441\u0440\u043E\u043A\u0438 \u0438 \u0438\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u0438.",
    icon: "check-square",
    accent: "#F97316",
    x: 65,
    y: 400,
    isCore: true,
    category: "support"
  },
  {
    id: "employees",
    name: "\u0421\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0438",
    shortName: "\u0421\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0438",
    description: "\u041A\u043E\u043C\u0430\u043D\u0434\u0430 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438, \u0440\u043E\u043B\u0438, \u043F\u043E\u0434\u0440\u0430\u0437\u0434\u0435\u043B\u0435\u043D\u0438\u044F, \u043A\u043E\u043D\u0442\u0430\u043A\u0442\u044B \u0438 \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043F\u043E \u0442\u0435\u043A\u0443\u0449\u0438\u043C \u0437\u0430\u0434\u0430\u0447\u0430\u043C.",
    icon: "badge-check",
    accent: "#A78BFA",
    x: 365,
    y: 400,
    isCore: true,
    category: "support"
  }
];
var DEFAULT_EDGES = [
  // Основной сквозной бизнес-процесс
  { id: "e-mkt-sales", from: "marketing", to: "sales", label: "\u041B\u0438\u0434\u044B", kind: "process" },
  { id: "e-sales-clients", from: "sales", to: "clients", label: "\u041A\u043B\u0438\u0435\u043D\u0442\u044B", kind: "process" },
  { id: "e-clients-orders", from: "clients", to: "orders", label: "\u0417\u0430\u043A\u0430\u0437\u044B", kind: "process" },
  { id: "e-products-orders", from: "products", to: "orders", label: "\u0421\u043E\u0441\u0442\u0430\u0432", kind: "data" },
  { id: "e-orders-prod", from: "orders", to: "production", label: "\u0412 \u0440\u0430\u0431\u043E\u0442\u0443", kind: "process" },
  { id: "e-prod-finance", from: "production", to: "finance", label: "\u0421\u0435\u0431\u0435\u0441\u0442\u043E\u0438\u043C\u043E\u0441\u0442\u044C", kind: "data" },
  { id: "e-orders-finance", from: "orders", to: "finance", label: "\u041E\u043F\u043B\u0430\u0442\u0430", kind: "process" },
  { id: "e-finance-analytics", from: "finance", to: "analytics", label: "P&L", kind: "data" },
  { id: "e-sales-analytics", from: "sales", to: "analytics", label: "\u0412\u043E\u0440\u043E\u043D\u043A\u0430", kind: "data" },
  { id: "e-clients-docs", from: "clients", to: "documents", label: "\u0414\u043E\u0433\u043E\u0432\u043E\u0440\u044B", kind: "data" },
  { id: "e-orders-docs", from: "orders", to: "documents", label: "\u0410\u043A\u0442\u044B \u0438 \u0441\u0447\u0435\u0442\u0430", kind: "data" },
  { id: "e-emp-tasks", from: "employees", to: "tasks", label: "\u041D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F", kind: "data" },
  { id: "e-tasks-prod", from: "tasks", to: "production", label: "\u041A\u043E\u043D\u0442\u0440\u043E\u043B\u044C", kind: "data" },
  // Радиальные связи с центром компании
  { id: "h-comp-sales", from: "company", to: "sales", label: "\u041F\u043B\u0430\u043D \u043F\u0440\u043E\u0434\u0430\u0436", kind: "hub" },
  { id: "h-comp-clients", from: "company", to: "clients", label: "\u041F\u043E\u0440\u0442\u0444\u0435\u043B\u044C", kind: "hub" },
  { id: "h-comp-orders", from: "company", to: "orders", label: "\u041F\u043E\u0442\u043E\u043A \u0437\u0430\u043A\u0430\u0437\u043E\u0432", kind: "hub" },
  { id: "h-comp-prod", from: "company", to: "production", label: "\u041C\u043E\u0449\u043D\u043E\u0441\u0442\u0438", kind: "hub" },
  { id: "h-comp-finance", from: "company", to: "finance", label: "\u041F\u0440\u0438\u0431\u044B\u043B\u044C", kind: "hub" },
  { id: "h-comp-analytics", from: "company", to: "analytics", label: "\u0421\u0432\u043E\u0434\u043A\u0430", kind: "hub" },
  { id: "h-comp-emp", from: "company", to: "employees", label: "\u041A\u043E\u043C\u0430\u043D\u0434\u0430", kind: "hub" },
  { id: "h-comp-products", from: "company", to: "products", label: "\u041A\u0430\u0442\u0430\u043B\u043E\u0433", kind: "hub" },
  { id: "h-comp-docs", from: "company", to: "documents", label: "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u043E\u043E\u0431\u043E\u0440\u043E\u0442", kind: "hub" },
  { id: "h-comp-tasks", from: "company", to: "tasks", label: "\u041F\u0440\u043E\u0446\u0435\u0441\u0441\u044B", kind: "hub" },
  { id: "h-comp-mkt", from: "company", to: "marketing", label: "\u0420\u043E\u0441\u0442", kind: "hub" }
];
function createSeedWorkspace() {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    version: 1,
    lastUpdatedAt: now,
    company: {
      name: "\u0412\u0435\u043A\u0442\u043E\u0440 \u0413\u0440\u0443\u043F\u043F",
      tagline: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E \u0438 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0430 \u043C\u043E\u0434\u0443\u043B\u044C\u043D\u043E\u0433\u043E \u0441\u043A\u043B\u0430\u0434\u0441\u043A\u043E\u0433\u043E \u0438 \u0442\u043E\u0440\u0433\u043E\u0432\u043E\u0433\u043E \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u044F",
      industry: "\u041F\u0440\u043E\u043C\u044B\u0448\u043B\u0435\u043D\u043D\u043E\u0435 \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u0435 (B2B)",
      city: "\u0415\u043A\u0430\u0442\u0435\u0440\u0438\u043D\u0431\u0443\u0440\u0433",
      taxId: "6671094820",
      currency: "RUB",
      isDemoData: true
    },
    modules: DEFAULT_MODULES.map((m) => ({ ...m })),
    edges: DEFAULT_EDGES.map((e) => ({ ...e })),
    employees: [
      {
        id: "emp-1",
        name: "\u0410\u043B\u0435\u043A\u0441\u0435\u0439 \u041C\u043E\u0440\u043E\u0437\u043E\u0432",
        role: "\u0420\u0443\u043A\u043E\u0432\u043E\u0434\u0438\u0442\u0435\u043B\u044C \u043F\u0440\u043E\u0434\u0430\u0436",
        department: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
        email: "a.morozov@vector-demo.ru",
        phone: "+7 (912) 410-18-22",
        status: "active",
        notes: "\u0412\u0435\u0434\u0451\u0442 \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0445 \u043A\u043E\u0440\u043F\u043E\u0440\u0430\u0442\u0438\u0432\u043D\u044B\u0445 \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u0432 \u0438 \u0442\u0435\u043D\u0434\u0435\u0440\u043D\u044B\u0435 \u0441\u0434\u0435\u043B\u043A\u0438.",
        createdAt: "2026-01-10T09:00:00Z",
        updatedAt: "2026-12-18T11:30:00Z"
      },
      {
        id: "emp-2",
        name: "\u0414\u0430\u0440\u044C\u044F \u0421\u043E\u043A\u043E\u043B\u043E\u0432\u0430",
        role: "\u041C\u0435\u043D\u0435\u0434\u0436\u0435\u0440 \u043F\u043E \u0440\u0430\u0431\u043E\u0442\u0435 \u0441 \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C\u0438",
        department: "\u041F\u0440\u043E\u0434\u0430\u0436\u0438",
        email: "d.sokolova@vector-demo.ru",
        phone: "+7 (912) 410-34-09",
        status: "active",
        notes: "\u0421\u043E\u043F\u0440\u043E\u0432\u043E\u0436\u0434\u0435\u043D\u0438\u0435 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0445 \u0437\u0430\u043A\u0430\u0437\u043E\u0432 \u0438 \u0440\u0430\u0441\u0448\u0438\u0440\u0435\u043D\u0438\u0435 \u043F\u043E\u0441\u0442\u0430\u0432\u043E\u043A.",
        createdAt: "2026-02-04T09:00:00Z",
        updatedAt: "2026-12-20T14:00:00Z"
      },
      {
        id: "emp-3",
        name: "\u0418\u0433\u043E\u0440\u044C \u041B\u0435\u0431\u0435\u0434\u0435\u0432",
        role: "\u041D\u0430\u0447\u0430\u043B\u044C\u043D\u0438\u043A \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430",
        department: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
        email: "i.lebedev@vector-demo.ru",
        phone: "+7 (912) 410-55-14",
        status: "active",
        notes: "\u041F\u043B\u0430\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u0446\u0435\u0445\u0430 \u043C\u0435\u0442\u0430\u043B\u043B\u043E\u043A\u043E\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0439 \u0438 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u043E\u0442\u0433\u0440\u0443\u0437\u043E\u043A.",
        createdAt: "2025-11-12T09:00:00Z",
        updatedAt: "2026-12-22T08:15:00Z"
      },
      {
        id: "emp-4",
        name: "\u041C\u0430\u0440\u0438\u043D\u0430 \u041E\u0440\u043B\u043E\u0432\u0430",
        role: "\u0424\u0438\u043D\u0430\u043D\u0441\u043E\u0432\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u0451\u0440",
        department: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B",
        email: "m.orlova@vector-demo.ru",
        phone: "+7 (912) 410-72-41",
        status: "active",
        notes: "\u041A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u0434\u0435\u0431\u0438\u0442\u043E\u0440\u0441\u043A\u043E\u0439 \u0437\u0430\u0434\u043E\u043B\u0436\u0435\u043D\u043D\u043E\u0441\u0442\u0438, P&L \u0438 \u043F\u043B\u0430\u0442\u0451\u0436\u043D\u044B\u0439 \u043A\u0430\u043B\u0435\u043D\u0434\u0430\u0440\u044C.",
        createdAt: "2025-09-01T09:00:00Z",
        updatedAt: "2026-12-23T16:40:00Z"
      },
      {
        id: "emp-5",
        name: "\u0410\u0440\u0442\u0451\u043C \u0412\u043E\u043B\u043A\u043E\u0432",
        role: "\u041C\u0430\u0440\u043A\u0435\u0442\u043E\u043B\u043E\u0433-\u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A",
        department: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
        email: "a.volkov@vector-demo.ru",
        phone: "+7 (912) 410-63-05",
        status: "active",
        notes: "B2B-\u043B\u0438\u0434\u043E\u0433\u0435\u043D\u0435\u0440\u0430\u0446\u0438\u044F, \u043E\u0442\u0440\u0430\u0441\u043B\u0435\u0432\u044B\u0435 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0438 \u0438 \u0441\u043A\u0432\u043E\u0437\u043D\u0430\u044F \u0430\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430.",
        createdAt: "2026-03-14T09:00:00Z",
        updatedAt: "2026-12-21T10:10:00Z"
      },
      {
        id: "emp-6",
        name: "\u0415\u043B\u0435\u043D\u0430 \u041A\u0438\u0441\u0435\u043B\u0451\u0432\u0430",
        role: "\u0418\u043D\u0436\u0435\u043D\u0435\u0440 \u041E\u0422\u041A",
        department: "\u041F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
        email: "e.kiseleva@vector-demo.ru",
        phone: "+7 (912) 410-91-33",
        status: "vacation",
        notes: "\u041F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u0433\u0435\u043E\u043C\u0435\u0442\u0440\u0438\u0438, \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0438 \u0438 \u043A\u043E\u043C\u043F\u043B\u0435\u043A\u0442\u0430\u0446\u0438\u0438 \u043F\u0435\u0440\u0435\u0434 \u0443\u043F\u0430\u043A\u043E\u0432\u043A\u043E\u0439.",
        createdAt: "2026-04-02T09:00:00Z",
        updatedAt: "2026-12-19T12:00:00Z"
      }
    ],
    marketingChannels: [
      {
        id: "mkt-1",
        name: "\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u043D\u0430\u044F \u0440\u0435\u043A\u043B\u0430\u043C\u0430 B2B",
        type: "PPC",
        budget: 42e4,
        leadsCount: 68,
        convertedCount: 16,
        status: "active",
        ownerId: "emp-5",
        notes: "\u0417\u0430\u043F\u0440\u043E\u0441\u044B \u043F\u043E \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u043D\u044B\u043C \u0441\u0438\u0441\u0442\u0435\u043C\u0430\u043C \u0438 \u043C\u043E\u0434\u0443\u043B\u044C\u043D\u044B\u043C \u0446\u0435\u0445\u0430\u043C.",
        createdAt: "2026-08-01T09:00:00Z",
        updatedAt: "2026-12-22T12:00:00Z"
      },
      {
        id: "mkt-2",
        name: "\u041E\u0442\u0440\u0430\u0441\u043B\u0435\u0432\u044B\u0435 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0438 (\u0423\u0440\u0430\u043B)",
        type: "Events",
        budget: 65e4,
        leadsCount: 41,
        convertedCount: 12,
        status: "active",
        ownerId: "emp-5",
        notes: "\u0421\u0442\u0435\u043D\u0434 \u043D\u0430 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0435 \u0441\u043A\u043B\u0430\u0434\u0441\u043A\u043E\u0439 \u043B\u043E\u0433\u0438\u0441\u0442\u0438\u043A\u0438 \u0438 \u043F\u0440\u044F\u043C\u044B\u0435 \u0432\u0441\u0442\u0440\u0435\u0447\u0438 \u0441 \u0434\u0438\u0440\u0435\u043A\u0442\u043E\u0440\u0430\u043C\u0438.",
        createdAt: "2026-07-10T09:00:00Z",
        updatedAt: "2026-12-17T15:30:00Z"
      },
      {
        id: "mkt-3",
        name: "\u041E\u0440\u0433\u0430\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043F\u043E\u0438\u0441\u043A (SEO)",
        type: "SEO",
        budget: 18e4,
        leadsCount: 54,
        convertedCount: 11,
        status: "active",
        ownerId: "emp-5",
        notes: "\u041F\u043E\u0441\u0430\u0434\u043E\u0447\u043D\u044B\u0435 \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u044B \u0441 \u0442\u0435\u0445\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u043C\u0438 \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430\u043C\u0438 \u0438 \u043A\u0430\u043B\u044C\u043A\u0443\u043B\u044F\u0442\u043E\u0440\u043E\u043C \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0438.",
        createdAt: "2026-06-05T09:00:00Z",
        updatedAt: "2026-12-20T09:45:00Z"
      },
      {
        id: "mkt-4",
        name: "\u041F\u0430\u0440\u0442\u043D\u0451\u0440\u0441\u043A\u0430\u044F \u0441\u0435\u0442\u044C \u0438\u043D\u0442\u0435\u0433\u0440\u0430\u0442\u043E\u0440\u043E\u0432",
        type: "Partner",
        budget: 24e4,
        leadsCount: 24,
        convertedCount: 9,
        status: "active",
        ownerId: "emp-1",
        notes: "\u0410\u0433\u0435\u043D\u0442\u0441\u043A\u043E\u0435 \u0432\u043E\u0437\u043D\u0430\u0433\u0440\u0430\u0436\u0434\u0435\u043D\u0438\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u043D\u044B\u043C \u0431\u044E\u0440\u043E \u0438 \u0441\u0442\u0440\u043E\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u043C \u043F\u043E\u0434\u0440\u044F\u0434\u0447\u0438\u043A\u0430\u043C.",
        createdAt: "2026-05-19T09:00:00Z",
        updatedAt: "2026-12-21T18:00:00Z"
      },
      {
        id: "mkt-5",
        name: "Email-\u0446\u0435\u043F\u043E\u0447\u043A\u0438 \u043F\u043E \u0431\u0430\u0437\u0435 \u0441\u043D\u0430\u0431\u0436\u0435\u043D\u0438\u044F",
        type: "Email",
        budget: 85e3,
        leadsCount: 19,
        convertedCount: 3,
        status: "testing",
        ownerId: "emp-5",
        notes: "\u0422\u0435\u0441\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043E\u0444\u0444\u0435\u0440\u0430 \u043D\u0430 \u0441\u0435\u0437\u043E\u043D\u043D\u0443\u044E \u0440\u0435\u0432\u0438\u0437\u0438\u044E \u0441\u043A\u043B\u0430\u0434\u043E\u0432.",
        createdAt: "2026-10-01T09:00:00Z",
        updatedAt: "2026-12-19T11:20:00Z"
      }
    ],
    clients: [
      {
        id: "cli-1",
        name: "\u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A",
        contactPerson: "\u0421\u0435\u0440\u0433\u0435\u0439 \u041F\u0430\u043D\u043E\u0432",
        email: "s.panov@severlog-demo.ru",
        phone: "+7 (343) 220-11-40",
        segment: "Enterprise",
        status: "active",
        ownerId: "emp-1",
        city: "\u0415\u043A\u0430\u0442\u0435\u0440\u0438\u043D\u0431\u0443\u0440\u0433",
        notes: "\u041A\u043B\u044E\u0447\u0435\u0432\u043E\u0439 \u043A\u043B\u0438\u0435\u043D\u0442 \u043F\u043E \u043E\u0441\u043D\u0430\u0449\u0435\u043D\u0438\u044E \u0440\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0445 \u0446\u0435\u043D\u0442\u0440\u043E\u0432.",
        interactions: [
          { id: "int-1", date: "2026-12-14", type: "meeting", summary: "\u0421\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u043B\u0438 \u0441\u043F\u0435\u0446\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u044E \u0432\u0442\u043E\u0440\u043E\u0439 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441\u043A\u043B\u0430\u0434\u0430 \u043D\u0430 1 400 \u043F\u0430\u043B\u043B\u0435\u0442\u043E\u043C\u0435\u0441\u0442." },
          { id: "int-2", date: "2026-12-21", type: "call", summary: "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D \u0433\u0440\u0430\u0444\u0438\u043A \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u044B \u0438 \u0432\u044B\u0435\u0437\u0434 \u043C\u043E\u043D\u0442\u0430\u0436\u043D\u0438\u043A\u043E\u0432." }
        ],
        createdAt: "2026-02-15T10:00:00Z",
        updatedAt: "2026-12-21T14:20:00Z"
      },
      {
        id: "cli-2",
        name: "\u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 \u0420\u0438\u0442\u0435\u0439\u043B",
        contactPerson: "\u0410\u043D\u043D\u0430 \u0413\u0440\u043E\u043C\u043E\u0432\u0430",
        email: "a.gromova@technosphere-demo.ru",
        phone: "+7 (495) 602-88-15",
        segment: "Enterprise",
        status: "active",
        ownerId: "emp-1",
        city: "\u041C\u043E\u0441\u043A\u0432\u0430",
        notes: "\u0424\u0435\u0434\u0435\u0440\u0430\u043B\u044C\u043D\u0430\u044F \u0441\u0435\u0442\u044C, \u0440\u0435\u0433\u0443\u043B\u044F\u0440\u043D\u044B\u0435 \u043A\u0432\u0430\u0440\u0442\u0430\u043B\u044C\u043D\u044B\u0435 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0438 \u0442\u043E\u0440\u0433\u043E\u0432\u044B\u0445 \u043C\u043E\u0434\u0443\u043B\u0435\u0439.",
        interactions: [
          { id: "int-3", date: "2026-12-18", type: "email", summary: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D\u043D\u044B\u0439 \u043F\u0440\u0430\u0439\u0441-\u043B\u0438\u0441\u0442 \u0438 \u0447\u0435\u0440\u0442\u0451\u0436 \u043E\u0441\u0442\u0440\u043E\u0432\u043D\u044B\u0445 \u0432\u0438\u0442\u0440\u0438\u043D." }
        ],
        createdAt: "2026-04-08T11:00:00Z",
        updatedAt: "2026-12-18T16:10:00Z"
      },
      {
        id: "cli-3",
        name: "\u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E \u0423\u0440\u0430\u043B",
        contactPerson: "\u0412\u0438\u043A\u0442\u043E\u0440 \u0417\u0430\u0439\u0446\u0435\u0432",
        email: "v.zaitsev@promagro-demo.ru",
        phone: "+7 (351) 790-44-02",
        segment: "SMB",
        status: "active",
        ownerId: "emp-2",
        city: "\u0427\u0435\u043B\u044F\u0431\u0438\u043D\u0441\u043A",
        notes: "\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0443\u0441\u0438\u043B\u0435\u043D\u043D\u0430\u044F \u0430\u043D\u0442\u0438\u043A\u043E\u0440\u0440\u043E\u0437\u0438\u0439\u043D\u0430\u044F \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0430 \u043A\u043E\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0439.",
        interactions: [
          { id: "int-4", date: "2026-12-12", type: "call", summary: "\u041E\u0431\u0441\u0443\u0434\u0438\u043B\u0438 \u0441\u0440\u043E\u043A\u0438 \u0438\u0437\u0433\u043E\u0442\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0440\u0430\u043C\u043E\u043A \u0438 \u043F\u043E\u0440\u043E\u0448\u043A\u043E\u0432\u043E\u0433\u043E \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F." }
        ],
        createdAt: "2026-06-22T09:30:00Z",
        updatedAt: "2026-12-16T10:40:00Z"
      },
      {
        id: "cli-4",
        name: "\u041C\u0435\u0434\u041A\u043E\u043C\u043F\u043B\u0435\u043A\u0441 \u041F\u043B\u044E\u0441",
        contactPerson: "\u041E\u043B\u044C\u0433\u0430 \u0411\u0435\u043B\u043E\u0432\u0430",
        email: "o.belova@medcomplex-demo.ru",
        phone: "+7 (843) 511-29-70",
        segment: "SMB",
        status: "prospect",
        ownerId: "emp-2",
        city: "\u041A\u0430\u0437\u0430\u043D\u044C",
        notes: "\u0412\u044B\u0431\u0438\u0440\u0430\u044E\u0442 \u043F\u043E\u0441\u0442\u0430\u0432\u0449\u0438\u043A\u0430 \u0447\u0438\u0441\u0442\u044B\u0445 \u0441\u043A\u043B\u0430\u0434\u0441\u043A\u0438\u0445 \u0448\u043A\u0430\u0444\u043E\u0432 \u0438 \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u0435\u0439.",
        interactions: [
          { id: "int-5", date: "2026-12-19", type: "meeting", summary: "\u041E\u043D\u043B\u0430\u0439\u043D-\u043F\u0440\u0435\u0437\u0435\u043D\u0442\u0430\u0446\u0438\u044F \u0442\u0438\u043F\u043E\u0432\u044B\u0445 \u0440\u0435\u0448\u0435\u043D\u0438\u0439 \u0438\u0437 \u043D\u0435\u0440\u0436\u0430\u0432\u0435\u044E\u0449\u0435\u0439 \u0441\u0442\u0430\u043B\u0438." }
        ],
        createdAt: "2026-11-05T13:00:00Z",
        updatedAt: "2026-12-19T17:15:00Z"
      },
      {
        id: "cli-5",
        name: "\u0411\u0430\u043B\u0442\u041F\u043E\u0440\u0442 \u0422\u0435\u0440\u043C\u0438\u043D\u0430\u043B",
        contactPerson: "\u041D\u0438\u043A\u043E\u043B\u0430\u0439 \u0414\u0435\u043D\u0438\u0441\u043E\u0432",
        email: "n.denisov@baltport-demo.ru",
        phone: "+7 (812) 401-67-23",
        segment: "Partner",
        status: "active",
        ownerId: "emp-1",
        city: "\u0421\u0430\u043D\u043A\u0442-\u041F\u0435\u0442\u0435\u0440\u0431\u0443\u0440\u0433",
        notes: "\u0418\u043D\u0442\u0435\u0433\u0440\u0430\u0446\u0438\u044F \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043D\u044B\u0445 \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C \u0432 \u0434\u0435\u0439\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0439 \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B.",
        interactions: [
          { id: "int-6", date: "2026-12-20", type: "note", summary: "\u041F\u043E\u043B\u0443\u0447\u0435\u043D \u0430\u043A\u0442 \u0437\u0430\u043C\u0435\u0440\u0430 \u043F\u0435\u0440\u0435\u043A\u0440\u044B\u0442\u0438\u0439 \u043E\u0442 \u0438\u043D\u0436\u0435\u043D\u0435\u0440\u0430 \u0437\u0430\u043A\u0430\u0437\u0447\u0438\u043A\u0430." }
        ],
        createdAt: "2026-07-12T08:45:00Z",
        updatedAt: "2026-12-20T12:30:00Z"
      }
    ],
    products: [
      {
        id: "prd-1",
        sku: "VG-ST-200",
        name: "\u0421\u0442\u0435\u043B\u043B\u0430\u0436 \u043F\u0430\u043B\u043B\u0435\u0442\u043D\u044B\u0439 VG-200",
        category: "\u0421\u043A\u043B\u0430\u0434\u0441\u043A\u0438\u0435 \u0441\u0438\u0441\u0442\u0435\u043C\u044B",
        price: 185e3,
        cost: 112e3,
        unit: "\u0441\u0435\u043A\u0446\u0438\u044F",
        active: true,
        description: "\u0423\u0441\u0438\u043B\u0435\u043D\u043D\u0430\u044F \u0441\u0435\u043A\u0446\u0438\u044F \u0433\u0440\u0443\u0437\u043E\u043F\u043E\u0434\u044A\u0451\u043C\u043D\u043E\u0441\u0442\u044C\u044E \u0434\u043E 4,5 \u0442 \u043D\u0430 \u044F\u0440\u0443\u0441 \u0441 \u043E\u0446\u0438\u043D\u043A\u043E\u0432\u0430\u043D\u043D\u044B\u043C\u0438 \u0440\u0430\u043C\u0430\u043C\u0438.",
        createdAt: "2025-10-01T09:00:00Z",
        updatedAt: "2026-12-10T10:00:00Z"
      },
      {
        id: "prd-2",
        sku: "VG-MZ-45",
        name: "\u041C\u043E\u0434\u0443\u043B\u044C\u043D\u0430\u044F \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043D\u0430\u044F \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C\u0430",
        category: "\u041C\u0435\u0437\u043E\u043D\u0438\u043D\u044B",
        price: 92e4,
        cost: 59e4,
        unit: "\u043A\u043E\u043C\u043F\u043B\u0435\u043A\u0442",
        active: true,
        description: "\u0414\u0432\u0443\u0445\u044A\u044F\u0440\u0443\u0441\u043D\u0430\u044F \u043D\u0435\u0441\u0443\u0449\u0430\u044F \u043A\u043E\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u044F \u0441 \u043E\u0433\u0440\u0430\u0436\u0434\u0435\u043D\u0438\u044F\u043C\u0438 \u0438 \u043B\u0435\u0441\u0442\u043D\u0438\u0447\u043D\u044B\u043C \u043C\u0430\u0440\u0448\u0435\u043C.",
        createdAt: "2025-10-15T09:00:00Z",
        updatedAt: "2026-12-15T10:00:00Z"
      },
      {
        id: "prd-3",
        sku: "VG-RT-12",
        name: "\u0422\u043E\u0440\u0433\u043E\u0432\u044B\u0439 \u043E\u0441\u0442\u0440\u043E\u0432\u043D\u043E\u0439 \u043C\u043E\u0434\u0443\u043B\u044C",
        category: "\u0420\u0438\u0442\u0435\u0439\u043B",
        price: 14e4,
        cost: 84e3,
        unit: "\u043C\u043E\u0434\u0443\u043B\u044C",
        active: true,
        description: "\u0421\u0431\u043E\u0440\u043D\u044B\u0439 \u043C\u0435\u0442\u0430\u043B\u043B\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u043C\u043E\u0434\u0443\u043B\u044C \u0441 \u043F\u043E\u0440\u043E\u0448\u043A\u043E\u0432\u044B\u043C \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u0435\u043C \u0438 \u043F\u043E\u0434\u0441\u0432\u0435\u0442\u043A\u043E\u0439.",
        createdAt: "2026-01-20T09:00:00Z",
        updatedAt: "2026-12-11T10:00:00Z"
      },
      {
        id: "prd-4",
        sku: "VG-IN-01",
        name: "\u0428\u0435\u0444-\u043C\u043E\u043D\u0442\u0430\u0436 \u0438 \u043F\u0443\u0441\u043A\u043E\u043D\u0430\u043B\u0430\u0434\u043A\u0430",
        category: "\u0421\u0435\u0440\u0432\u0438\u0441",
        price: 165e3,
        cost: 78e3,
        unit: "\u0443\u0441\u043B\u0443\u0433\u0430",
        active: true,
        description: "\u0412\u044B\u0435\u0437\u0434 \u043C\u043E\u043D\u0442\u0430\u0436\u043D\u043E\u0439 \u0431\u0440\u0438\u0433\u0430\u0434\u044B, \u0430\u043D\u043A\u0435\u0440\u043D\u043E\u0435 \u043A\u0440\u0435\u043F\u043B\u0435\u043D\u0438\u0435 \u0438 \u0438\u0441\u043F\u044B\u0442\u0430\u043D\u0438\u044F \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0438.",
        createdAt: "2025-11-01T09:00:00Z",
        updatedAt: "2026-12-08T10:00:00Z"
      },
      {
        id: "prd-5",
        sku: "VG-SS-30",
        name: "\u0421\u0442\u0435\u043B\u043B\u0430\u0436 \u0430\u0440\u0445\u0438\u0432\u043D\u044B\u0439 \u043D\u0435\u0440\u0436\u0430\u0432\u0435\u044E\u0449\u0438\u0439",
        category: "\u0421\u043F\u0435\u0446\u0441\u0435\u0440\u0438\u044F",
        price: 98e3,
        cost: 61e3,
        unit: "\u0441\u0435\u043A\u0446\u0438\u044F",
        active: false,
        description: "\u0421\u0435\u0440\u0438\u044F \u0434\u043B\u044F \u043B\u0430\u0431\u043E\u0440\u0430\u0442\u043E\u0440\u0438\u0439 \u0438 \u0444\u0430\u0440\u043C\u0430\u0446\u0435\u0432\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0445 \u0441\u043A\u043B\u0430\u0434\u043E\u0432 (\u043F\u043E\u0434 \u0437\u0430\u043A\u0430\u0437).",
        createdAt: "2026-03-10T09:00:00Z",
        updatedAt: "2026-12-01T10:00:00Z"
      }
    ],
    deals: [
      {
        id: "deal-1",
        title: "\u041E\u0441\u043D\u0430\u0449\u0435\u043D\u0438\u0435 2-\u0439 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0441\u043A\u043B\u0430\u0434\u0430",
        clientId: "cli-1",
        channelId: "mkt-4",
        ownerId: "emp-1",
        amount: 245e4,
        stage: "won",
        probability: 100,
        expectedCloseDate: "2026-12-15",
        notes: "\u041A\u043E\u043D\u0442\u0440\u0430\u043A\u0442 \u043F\u043E\u0434\u043F\u0438\u0441\u0430\u043D, \u043F\u0435\u0440\u0435\u0434\u0430\u043D \u0432 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E \u0438 \u0444\u0438\u043D\u0430\u043D\u0441\u044B.",
        createdAt: "2026-11-02T10:00:00Z",
        updatedAt: "2026-12-15T15:00:00Z"
      },
      {
        id: "deal-2",
        title: "\u0421\u0435\u0440\u0438\u044F \u0442\u043E\u0440\u0433\u043E\u0432\u044B\u0445 \u043C\u043E\u0434\u0443\u043B\u0435\u0439 (12 \u043C\u0430\u0433\u0430\u0437\u0438\u043D\u043E\u0432)",
        clientId: "cli-2",
        channelId: "mkt-1",
        ownerId: "emp-1",
        amount: 168e4,
        stage: "negotiation",
        probability: 75,
        expectedCloseDate: "2027-01-18",
        notes: "\u0418\u0434\u0451\u0442 \u0441\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u043D\u0438\u0435 \u0433\u0440\u0430\u0444\u0438\u043A\u0430 \u043E\u0442\u0433\u0440\u0443\u0437\u043E\u043A \u043F\u043E \u0440\u0435\u0433\u0438\u043E\u043D\u0430\u043C.",
        createdAt: "2026-11-28T11:20:00Z",
        updatedAt: "2026-12-22T12:10:00Z"
      },
      {
        id: "deal-3",
        title: "\u0421\u0442\u0435\u043B\u043B\u0430\u0436\u0438 \u0434\u043B\u044F \u0437\u0435\u0440\u043D\u043E\u0432\u043E\u0433\u043E \u0442\u0435\u0440\u043C\u0438\u043D\u0430\u043B\u0430",
        clientId: "cli-3",
        channelId: "mkt-2",
        ownerId: "emp-2",
        amount: 91e4,
        stage: "won",
        probability: 100,
        expectedCloseDate: "2026-12-10",
        notes: "\u0421\u0434\u0435\u043B\u043A\u0430 \u0437\u0430\u043A\u0440\u044B\u0442\u0430, \u0437\u0430\u043A\u0430\u0437 \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u0432 \u0446\u0435\u0445\u0435.",
        createdAt: "2026-10-20T09:00:00Z",
        updatedAt: "2026-12-10T17:00:00Z"
      },
      {
        id: "deal-4",
        title: "\u041C\u0435\u0437\u043E\u043D\u0438\u043D \u0434\u043B\u044F \u0440\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0433\u043E \u0431\u043B\u043E\u043A\u0430",
        clientId: "cli-5",
        channelId: "mkt-2",
        ownerId: "emp-1",
        amount: 312e4,
        stage: "proposal",
        probability: 55,
        expectedCloseDate: "2027-01-29",
        notes: "\u041D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E \u043A\u043E\u043C\u043C\u0435\u0440\u0447\u0435\u0441\u043A\u043E\u0435 \u043F\u0440\u0435\u0434\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0441 3D-\u0440\u0430\u0441\u0447\u0451\u0442\u043E\u043C \u043D\u0430\u0433\u0440\u0443\u0437\u043E\u043A.",
        createdAt: "2026-12-03T14:00:00Z",
        updatedAt: "2026-12-21T09:30:00Z"
      },
      {
        id: "deal-5",
        title: "\u0410\u0440\u0445\u0438\u0432\u043D\u044B\u0435 \u0441\u0435\u043A\u0446\u0438\u0438 \u0434\u043B\u044F \u0444\u0430\u0440\u043C\u0441\u043A\u043B\u0430\u0434\u0430",
        clientId: "cli-4",
        channelId: "mkt-3",
        ownerId: "emp-2",
        amount: 54e4,
        stage: "qualification",
        probability: 30,
        expectedCloseDate: "2027-02-12",
        notes: "\u0423\u0442\u043E\u0447\u043D\u044F\u044E\u0442\u0441\u044F \u0442\u0440\u0435\u0431\u043E\u0432\u0430\u043D\u0438\u044F \u0441\u0435\u0440\u0442\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0438 \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F.",
        createdAt: "2026-12-12T10:30:00Z",
        updatedAt: "2026-12-20T16:40:00Z"
      },
      {
        id: "deal-6",
        title: "\u041F\u0438\u043B\u043E\u0442\u043D\u044B\u0439 \u043C\u043E\u0434\u0443\u043B\u044C \u0441\u0430\u043C\u043E\u0432\u044B\u0432\u043E\u0437\u0430",
        clientId: "cli-2",
        channelId: "mkt-5",
        ownerId: "emp-2",
        amount: 39e4,
        stage: "lead",
        probability: 15,
        expectedCloseDate: "2027-02-28",
        notes: "\u041F\u043E\u0441\u0442\u0443\u043F\u0438\u043B\u0430 \u0437\u0430\u044F\u0432\u043A\u0430 \u0438\u0437 email-\u0440\u0430\u0441\u0441\u044B\u043B\u043A\u0438, \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D \u043F\u0435\u0440\u0432\u0438\u0447\u043D\u044B\u0439 \u0441\u043E\u0437\u0432\u043E\u043D.",
        createdAt: "2026-12-22T08:00:00Z",
        updatedAt: "2026-12-22T08:00:00Z"
      }
    ],
    orders: [
      {
        id: "ord-1",
        number: "\u0417\u041A-2026-104",
        clientId: "cli-1",
        dealId: "deal-1",
        items: [
          { productId: "prd-1", quantity: 8, unitPrice: 185e3 },
          { productId: "prd-4", quantity: 1, unitPrice: 165e3 }
        ],
        totalAmount: 1645e3,
        status: "in_production",
        dueDate: "2027-01-15",
        ownerId: "emp-1",
        notes: "\u041F\u0435\u0440\u0432\u0430\u044F \u043F\u0430\u0440\u0442\u0438\u044F \u0438\u0437 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u0430 \u0441 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A.",
        createdAt: "2026-12-16T09:00:00Z",
        updatedAt: "2026-12-22T15:00:00Z"
      },
      {
        id: "ord-2",
        number: "\u0417\u041A-2026-105",
        clientId: "cli-3",
        dealId: "deal-3",
        items: [
          { productId: "prd-1", quantity: 4, unitPrice: 185e3 },
          { productId: "prd-4", quantity: 1, unitPrice: 165e3 }
        ],
        totalAmount: 905e3,
        status: "ready",
        dueDate: "2026-12-29",
        ownerId: "emp-2",
        notes: "\u041F\u0440\u043E\u0445\u043E\u0434\u0438\u0442 \u0444\u0438\u043D\u0430\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u041E\u0422\u041A \u043F\u0435\u0440\u0435\u0434 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u043E\u0439 \u0422\u041A.",
        createdAt: "2026-12-11T10:30:00Z",
        updatedAt: "2026-12-23T11:15:00Z"
      },
      {
        id: "ord-3",
        number: "\u0417\u041A-2026-106",
        clientId: "cli-2",
        items: [
          { productId: "prd-3", quantity: 6, unitPrice: 14e4 }
        ],
        totalAmount: 84e4,
        status: "shipped",
        dueDate: "2026-12-18",
        ownerId: "emp-1",
        notes: "\u041E\u0442\u0433\u0440\u0443\u0436\u0435\u043D\u043E \u0438 \u0441\u043C\u043E\u043D\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u043E \u0432 3 \u0442\u043E\u0440\u0433\u043E\u0432\u044B\u0445 \u0442\u043E\u0447\u043A\u0430\u0445 \u041C\u043E\u0441\u043A\u0432\u044B.",
        createdAt: "2026-11-24T12:00:00Z",
        updatedAt: "2026-12-18T18:30:00Z"
      },
      {
        id: "ord-4",
        number: "\u0417\u041A-2026-107",
        clientId: "cli-5",
        items: [
          { productId: "prd-2", quantity: 1, unitPrice: 92e4 },
          { productId: "prd-4", quantity: 1, unitPrice: 165e3 }
        ],
        totalAmount: 1085e3,
        status: "confirmed",
        dueDate: "2027-01-24",
        ownerId: "emp-1",
        notes: "\u041E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F \u0430\u0432\u0430\u043D\u0441\u043E\u0432\u044B\u0439 \u043F\u043B\u0430\u0442\u0451\u0436 \u043F\u0435\u0440\u0435\u0434 \u0437\u0430\u043A\u0443\u043F\u043A\u043E\u0439 \u0448\u0432\u0435\u043B\u043B\u0435\u0440\u0430.",
        createdAt: "2026-12-20T14:20:00Z",
        updatedAt: "2026-12-22T10:05:00Z"
      }
    ],
    productionJobs: [
      {
        id: "prdjob-1",
        code: "\u041F\u0420-401",
        title: "\u0421\u0432\u0430\u0440\u043A\u0430 \u0438 \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0430 \u0440\u0430\u043C VG-200 (8 \u0441\u0435\u043A\u0446\u0438\u0439)",
        orderId: "ord-1",
        stage: "assembly",
        dueDate: "2027-01-08",
        assigneeId: "emp-3",
        progress: 62,
        notes: "\u041C\u0435\u0442\u0430\u043B\u043B \u0440\u0430\u0441\u043A\u0440\u043E\u0435\u043D, \u0438\u0434\u0451\u0442 \u0441\u0431\u043E\u0440\u043A\u0430 \u0441\u0438\u043B\u043E\u0432\u044B\u0445 \u0441\u0432\u044F\u0437\u0435\u0439.",
        createdAt: "2026-12-17T08:00:00Z",
        updatedAt: "2026-12-23T09:40:00Z"
      },
      {
        id: "prdjob-2",
        code: "\u041F\u0420-402",
        title: "\u0410\u043D\u0442\u0438\u043A\u043E\u0440\u0440\u043E\u0437\u0438\u0439\u043D\u0430\u044F \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0430 \u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E",
        orderId: "ord-2",
        stage: "qc",
        dueDate: "2026-12-28",
        assigneeId: "emp-6",
        progress: 90,
        notes: "\u041E\u0441\u0442\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u043C\u0430\u0440\u043A\u0438\u0440\u043E\u0432\u043A\u0443 \u0443\u043F\u0430\u043A\u043E\u0432\u043E\u0447\u043D\u044B\u0445 \u043C\u0435\u0441\u0442.",
        createdAt: "2026-12-12T08:30:00Z",
        updatedAt: "2026-12-23T11:00:00Z"
      },
      {
        id: "prdjob-3",
        code: "\u041F\u0420-403",
        title: "\u041A\u043E\u043C\u043F\u043B\u0435\u043A\u0442\u0430\u0446\u0438\u044F \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u0430 \u0411\u0430\u043B\u0442\u041F\u043E\u0440\u0442",
        orderId: "ord-4",
        stage: "materials",
        dueDate: "2027-01-19",
        assigneeId: "emp-3",
        progress: 25,
        notes: "\u0420\u0435\u0437\u0435\u0440\u0432\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u0435 \u043B\u0438\u0441\u0442\u043E\u0432\u043E\u0433\u043E \u043F\u0440\u043E\u043A\u0430\u0442\u0430 \u0438 \u043A\u0440\u0435\u043F\u0435\u0436\u0430 \u0443 \u043F\u043E\u0441\u0442\u0430\u0432\u0449\u0438\u043A\u0430.",
        createdAt: "2026-12-21T09:00:00Z",
        updatedAt: "2026-12-22T16:15:00Z"
      },
      {
        id: "prdjob-4",
        code: "\u041F\u0420-398",
        title: "\u041E\u0441\u0442\u0440\u043E\u0432\u043D\u044B\u0435 \u043C\u043E\u0434\u0443\u043B\u0438 \u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 (6 \u0448\u0442.)",
        orderId: "ord-3",
        stage: "done",
        dueDate: "2026-12-16",
        assigneeId: "emp-3",
        progress: 100,
        notes: "\u0412\u044B\u043F\u0443\u0449\u0435\u043D\u043E \u0432 \u0441\u0440\u043E\u043A \u0438 \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043E \u0432 \u043B\u043E\u0433\u0438\u0441\u0442\u0438\u043A\u0443.",
        createdAt: "2026-11-26T08:00:00Z",
        updatedAt: "2026-12-16T18:00:00Z"
      }
    ],
    transactions: [
      {
        id: "fin-1",
        date: "2026-09-18",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u041F\u043E\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u0435 \u043F\u043E \u0440\u0430\u043C\u043E\u0447\u043D\u043E\u043C\u0443 \u0434\u043E\u0433\u043E\u0432\u043E\u0440\u0443 (\u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430)",
        amount: 142e4,
        status: "completed",
        clientId: "cli-2",
        createdAt: "2026-09-18T12:00:00Z",
        updatedAt: "2026-09-18T12:00:00Z"
      },
      {
        id: "fin-2",
        date: "2026-09-25",
        type: "expense",
        category: "\u0421\u044B\u0440\u044C\u0451 \u0438 \u043C\u0435\u0442\u0430\u043B\u043B",
        description: "\u0417\u0430\u043A\u0443\u043F\u043A\u0430 \u043F\u0440\u043E\u0444\u0438\u043B\u044C\u043D\u043E\u0439 \u0442\u0440\u0443\u0431\u044B \u0438 \u043B\u0438\u0441\u0442\u0430",
        amount: 76e4,
        status: "completed",
        createdAt: "2026-09-25T15:00:00Z",
        updatedAt: "2026-09-25T15:00:00Z"
      },
      {
        id: "fin-3",
        date: "2026-10-14",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u0410\u0432\u0430\u043D\u0441 \u0438 \u0437\u0430\u043A\u0440\u044B\u0442\u0438\u0435 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0438 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A (Q3)",
        amount: 185e4,
        status: "completed",
        clientId: "cli-1",
        createdAt: "2026-10-14T11:30:00Z",
        updatedAt: "2026-10-14T11:30:00Z"
      },
      {
        id: "fin-4",
        date: "2026-10-28",
        type: "expense",
        category: "\u0424\u041E\u0422 \u0438 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E",
        description: "\u0412\u044B\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u0440\u043F\u043B\u0430\u0442\u044B \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0439 \u0441\u043C\u0435\u043D\u0435",
        amount: 98e4,
        status: "completed",
        createdAt: "2026-10-28T16:00:00Z",
        updatedAt: "2026-10-28T16:00:00Z"
      },
      {
        id: "fin-5",
        date: "2026-11-19",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u041E\u043F\u043B\u0430\u0442\u0430 \u044D\u0442\u0430\u043F\u0430 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-106",
        amount: 84e4,
        status: "completed",
        orderId: "ord-3",
        clientId: "cli-2",
        createdAt: "2026-11-19T14:10:00Z",
        updatedAt: "2026-11-19T14:10:00Z"
      },
      {
        id: "fin-6",
        date: "2026-11-26",
        type: "expense",
        category: "\u041C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433",
        description: "\u0423\u0447\u0430\u0441\u0442\u0438\u0435 \u0432 \u043E\u0442\u0440\u0430\u0441\u043B\u0435\u0432\u043E\u0439 \u0432\u044B\u0441\u0442\u0430\u0432\u043A\u0435 \u0438 PPC",
        amount: 49e4,
        status: "completed",
        createdAt: "2026-11-26T10:00:00Z",
        updatedAt: "2026-11-26T10:00:00Z"
      },
      {
        id: "fin-7",
        date: "2026-12-16",
        type: "income",
        category: "\u041F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u0430",
        description: "\u0410\u0432\u0430\u043D\u0441 60% \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104 (\u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A)",
        amount: 987e3,
        status: "completed",
        orderId: "ord-1",
        clientId: "cli-1",
        createdAt: "2026-12-16T13:05:00Z",
        updatedAt: "2026-12-16T13:05:00Z"
      },
      {
        id: "fin-8",
        date: "2026-12-18",
        type: "income",
        category: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u043E\u0432",
        description: "\u041E\u043F\u043B\u0430\u0442\u0430 \u0437\u0430\u043A\u0430\u0437\u0430 \u0417\u041A-2026-105 (\u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E \u0423\u0440\u0430\u043B)",
        amount: 905e3,
        status: "completed",
        orderId: "ord-2",
        clientId: "cli-3",
        createdAt: "2026-12-18T11:45:00Z",
        updatedAt: "2026-12-18T11:45:00Z"
      },
      {
        id: "fin-9",
        date: "2026-12-20",
        type: "expense",
        category: "\u0421\u044B\u0440\u044C\u0451 \u0438 \u043C\u0435\u0442\u0430\u043B\u043B",
        description: "\u0417\u0430\u043A\u0443\u043F\u043A\u0430 \u043E\u0446\u0438\u043D\u043A\u043E\u0432\u0430\u043D\u043D\u044B\u0445 \u0440\u0430\u043C \u043F\u043E\u0434 \u0417\u041A-2026-104",
        amount: 54e4,
        status: "completed",
        orderId: "ord-1",
        createdAt: "2026-12-20T09:20:00Z",
        updatedAt: "2026-12-20T09:20:00Z"
      },
      {
        id: "fin-10",
        date: "2026-12-29",
        type: "income",
        category: "\u041F\u043B\u0430\u043D\u043E\u0432\u044B\u0439 \u0430\u0432\u0430\u043D\u0441",
        description: "\u041E\u0436\u0438\u0434\u0430\u0435\u043C\u044B\u0439 \u0430\u0432\u0430\u043D\u0441 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-107 (\u0411\u0430\u043B\u0442\u041F\u043E\u0440\u0442)",
        amount: 542500,
        status: "planned",
        orderId: "ord-4",
        clientId: "cli-5",
        createdAt: "2026-12-22T12:00:00Z",
        updatedAt: "2026-12-22T12:00:00Z"
      }
    ],
    tasks: [
      {
        id: "tsk-1",
        title: "\u0421\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u0442\u044C \u043E\u043A\u043D\u043E \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438 \u0441 \u0422\u041A \u0434\u043B\u044F \u0417\u041A-2026-105",
        moduleId: "orders",
        assigneeId: "emp-2",
        status: "in_progress",
        priority: "high",
        dueDate: "2026-12-27",
        relatedOrderId: "ord-2",
        relatedClientId: "cli-3",
        description: "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0437\u0430\u0431\u043E\u0440 \u043F\u0430\u043B\u043B\u0435\u0442 \u0438 \u0441\u0442\u0440\u0430\u0445\u043E\u0432\u043A\u0443 \u0433\u0440\u0443\u0437\u0430 \u0434\u043E \u0427\u0435\u043B\u044F\u0431\u0438\u043D\u0441\u043A\u0430.",
        createdAt: "2026-12-21T10:00:00Z",
        updatedAt: "2026-12-23T09:00:00Z"
      },
      {
        id: "tsk-2",
        title: "\u041F\u0440\u043E\u0432\u0435\u0441\u0442\u0438 \u043F\u0440\u043E\u043C\u0435\u0436\u0443\u0442\u043E\u0447\u043D\u0443\u044E \u043F\u0440\u0438\u0451\u043C\u043A\u0443 \u0441\u0432\u0430\u0440\u043A\u0438 \u041F\u0420-401",
        moduleId: "production",
        assigneeId: "emp-3",
        status: "todo",
        priority: "high",
        dueDate: "2026-12-28",
        relatedOrderId: "ord-1",
        relatedClientId: "cli-1",
        description: "\u0421\u0432\u0435\u0440\u0438\u0442\u044C \u0434\u0438\u0430\u0433\u043E\u043D\u0430\u043B\u0438 \u0440\u0430\u043C \u0441 \u0447\u0435\u0440\u0442\u0435\u0436\u043E\u043C \u043F\u0435\u0440\u0435\u0434 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u043E\u0439 \u0432 \u043C\u0430\u043B\u044F\u0440\u043D\u0443\u044E \u043A\u0430\u043C\u0435\u0440\u0443.",
        createdAt: "2026-12-22T08:30:00Z",
        updatedAt: "2026-12-22T08:30:00Z"
      },
      {
        id: "tsk-3",
        title: "\u041F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u0444\u0438\u043D\u0430\u043B\u044C\u043D\u044B\u0439 \u0440\u0430\u0441\u0447\u0451\u0442 \u0440\u0435\u043D\u0442\u0430\u0431\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u0438 Q4",
        moduleId: "finance",
        assigneeId: "emp-4",
        status: "review",
        priority: "medium",
        dueDate: "2026-12-30",
        description: "\u0421\u0432\u0435\u0441\u0442\u0438 \u0444\u0430\u043A\u0442\u0438\u0447\u0435\u0441\u043A\u0443\u044E \u0441\u0435\u0431\u0435\u0441\u0442\u043E\u0438\u043C\u043E\u0441\u0442\u044C \u0437\u0430\u043A\u0430\u0437\u043E\u0432 \u0438 \u043C\u0430\u0440\u043A\u0435\u0442\u0438\u043D\u0433\u043E\u0432\u044B\u0435 \u0440\u0430\u0441\u0445\u043E\u0434\u044B.",
        createdAt: "2026-12-19T14:00:00Z",
        updatedAt: "2026-12-23T15:10:00Z"
      },
      {
        id: "tsk-4",
        title: "\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u041A\u041F \u0434\u043B\u044F \u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 \u0420\u0438\u0442\u0435\u0439\u043B",
        moduleId: "sales",
        assigneeId: "emp-1",
        status: "in_progress",
        priority: "medium",
        dueDate: "2026-12-29",
        relatedClientId: "cli-2",
        description: "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u043E\u043F\u0446\u0438\u044E \u0431\u044B\u0441\u0442\u0440\u043E\u0439 \u0437\u0430\u043C\u0435\u043D\u044B \u0446\u0435\u043D\u043D\u0438\u043A\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u0435\u043B\u0435\u0439.",
        createdAt: "2026-12-20T11:00:00Z",
        updatedAt: "2026-12-22T17:00:00Z"
      },
      {
        id: "tsk-5",
        title: "\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0440\u0435\u0442\u0430\u0440\u0433\u0435\u0442\u0438\u043D\u0433 \u043F\u043E \u043F\u043E\u0441\u0435\u0442\u0438\u0442\u0435\u043B\u044F\u043C \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430",
        moduleId: "marketing",
        assigneeId: "emp-5",
        status: "done",
        priority: "low",
        dueDate: "2026-12-20",
        description: "\u0421\u0435\u0433\u043C\u0435\u043D\u0442\u044B \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u044B \u043F\u043E \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430\u043C \u043F\u0430\u043B\u043B\u0435\u0442\u043D\u044B\u0445 \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u0435\u0439 \u0438 \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043E\u0432.",
        createdAt: "2026-12-10T09:00:00Z",
        updatedAt: "2026-12-20T13:30:00Z"
      }
    ],
    documents: [
      {
        id: "doc-1",
        number: "\u0414\u041E\u0413-2026/088",
        title: "\u0414\u043E\u0433\u043E\u0432\u043E\u0440 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0438 \u2116088 \u2014 \u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A",
        category: "contract",
        clientId: "cli-1",
        orderId: "ord-1",
        ownerId: "emp-1",
        status: "signed",
        summary: "\u0420\u0430\u043C\u043E\u0447\u043D\u044B\u0439 \u0434\u043E\u0433\u043E\u0432\u043E\u0440 \u043D\u0430 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0443 \u0438 \u043C\u043E\u043D\u0442\u0430\u0436 \u0441\u0442\u0435\u043B\u043B\u0430\u0436\u043D\u043E\u0433\u043E \u043E\u0431\u043E\u0440\u0443\u0434\u043E\u0432\u0430\u043D\u0438\u044F.",
        createdAt: "2026-12-14T10:00:00Z",
        updatedAt: "2026-12-15T12:00:00Z"
      },
      {
        id: "doc-2",
        number: "\u0421\u041F\u0426-2026/104",
        title: "\u0421\u043F\u0435\u0446\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u044F \u043A \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104",
        category: "spec",
        clientId: "cli-1",
        orderId: "ord-1",
        ownerId: "emp-3",
        status: "signed",
        summary: "\u041F\u0435\u0440\u0435\u0447\u0435\u043D\u044C \u0440\u0430\u043C, \u0431\u0430\u043B\u043E\u043A, \u0430\u043D\u043A\u0435\u0440\u043E\u0432 \u0438 \u0434\u043E\u043F\u0443\u0441\u043A\u043E\u0432 \u043C\u043E\u043D\u0442\u0430\u0436\u0430.",
        createdAt: "2026-12-16T09:30:00Z",
        updatedAt: "2026-12-16T14:20:00Z"
      },
      {
        id: "doc-3",
        number: "\u0421\u0427-2026/219",
        title: "\u0421\u0447\u0451\u0442 \u043D\u0430 \u0430\u0432\u0430\u043D\u0441 \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-107",
        category: "invoice",
        clientId: "cli-5",
        orderId: "ord-4",
        ownerId: "emp-4",
        status: "review",
        summary: "50% \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u0430 \u043D\u0430 \u0437\u0430\u043A\u0443\u043F\u043A\u0443 \u043C\u0435\u0442\u0430\u043B\u043B\u043E\u043F\u0440\u043E\u043A\u0430\u0442\u0430 \u043F\u043E\u0434 \u043C\u0435\u0437\u043E\u043D\u0438\u043D\u043D\u0443\u044E \u043F\u043B\u0430\u0442\u0444\u043E\u0440\u043C\u0443.",
        createdAt: "2026-12-20T15:00:00Z",
        updatedAt: "2026-12-22T09:40:00Z"
      },
      {
        id: "doc-4",
        number: "\u0410\u041A\u0422-2026/071",
        title: "\u0410\u043A\u0442 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043D\u044B\u0445 \u0440\u0430\u0431\u043E\u0442 \u2014 \u0422\u0435\u0445\u043D\u043E\u0421\u0444\u0435\u0440\u0430 \u0420\u0438\u0442\u0435\u0439\u043B",
        category: "act",
        clientId: "cli-2",
        orderId: "ord-3",
        ownerId: "emp-1",
        status: "signed",
        summary: "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0442 \u043F\u043E\u0441\u0442\u0430\u0432\u043A\u0443 \u0438 \u0441\u0431\u043E\u0440\u043A\u0443 6 \u043E\u0441\u0442\u0440\u043E\u0432\u043D\u044B\u0445 \u043C\u043E\u0434\u0443\u043B\u0435\u0439 \u0431\u0435\u0437 \u0437\u0430\u043C\u0435\u0447\u0430\u043D\u0438\u0439.",
        createdAt: "2026-12-18T17:00:00Z",
        updatedAt: "2026-12-18T18:45:00Z"
      },
      {
        id: "doc-5",
        number: "\u0420\u0415\u0413-\u041E\u0422\u041A-04",
        title: "\u0420\u0435\u0433\u043B\u0430\u043C\u0435\u043D\u0442 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044F \u043A\u0430\u0447\u0435\u0441\u0442\u0432\u0430 \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0438",
        category: "regulation",
        ownerId: "emp-6",
        status: "draft",
        summary: "\u0412\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u044F\u044F \u0438\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u044F \u043F\u043E \u0437\u0430\u043C\u0435\u0440\u0443 \u0442\u043E\u043B\u0449\u0438\u043D\u044B \u043F\u043E\u0440\u043E\u0448\u043A\u043E\u0432\u043E\u0433\u043E \u043F\u043E\u043A\u0440\u044B\u0442\u0438\u044F.",
        createdAt: "2026-12-08T11:00:00Z",
        updatedAt: "2026-12-19T12:15:00Z"
      }
    ],
    customItems: [],
    auditLog: [
      {
        id: "aud-1",
        timestamp: "2026-12-23T11:15:00Z",
        moduleId: "orders",
        entityId: "ord-2",
        entityTitle: "\u0417\u041A-2026-105",
        action: "update",
        summary: "\u0421\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u043A\u0430\u0437\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D \u043D\u0430 \xAB\u0413\u043E\u0442\u043E\u0432 \u043A \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0435\xBB."
      },
      {
        id: "aud-2",
        timestamp: "2026-12-22T15:00:00Z",
        moduleId: "orders",
        entityId: "ord-1",
        entityTitle: "\u0417\u041A-2026-104",
        action: "update",
        summary: "\u0417\u0430\u043A\u0430\u0437 \u043F\u0435\u0440\u0435\u0434\u0430\u043D \u0432 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0443\u0440 (\u041F\u0420-401)."
      },
      {
        id: "aud-3",
        timestamp: "2026-12-22T08:00:00Z",
        moduleId: "sales",
        entityId: "deal-6",
        entityTitle: "\u041F\u0438\u043B\u043E\u0442\u043D\u044B\u0439 \u043C\u043E\u0434\u0443\u043B\u044C \u0441\u0430\u043C\u043E\u0432\u044B\u0432\u043E\u0437\u0430",
        action: "create",
        summary: "\u0421\u043E\u0437\u0434\u0430\u043D\u0430 \u043D\u043E\u0432\u0430\u044F \u0441\u0434\u0435\u043B\u043A\u0430 \u0438\u0437 \u043A\u0430\u043D\u0430\u043B\u0430 \xABEmail-\u0446\u0435\u043F\u043E\u0447\u043A\u0438 \u043F\u043E \u0431\u0430\u0437\u0435 \u0441\u043D\u0430\u0431\u0436\u0435\u043D\u0438\u044F\xBB."
      },
      {
        id: "aud-4",
        timestamp: "2026-12-20T09:20:00Z",
        moduleId: "finance",
        entityId: "fin-9",
        entityTitle: "\u0417\u0430\u043A\u0443\u043F\u043A\u0430 \u043E\u0446\u0438\u043D\u043A\u043E\u0432\u0430\u043D\u043D\u044B\u0445 \u0440\u0430\u043C \u043F\u043E\u0434 \u0417\u041A-2026-104",
        action: "create",
        summary: "\u0417\u0430\u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D \u0440\u0430\u0441\u0445\u043E\u0434 540 000 \u20BD \u0441 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u043E\u0439 \u043A \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104."
      },
      {
        id: "aud-5",
        timestamp: "2026-12-16T13:05:00Z",
        moduleId: "finance",
        entityId: "fin-7",
        entityTitle: "\u0410\u0432\u0430\u043D\u0441 60% \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104 (\u0421\u0435\u0432\u0435\u0440\u041B\u043E\u0433\u0438\u0441\u0442\u0438\u043A)",
        action: "create",
        summary: "\u0417\u0430\u0447\u0438\u0441\u043B\u0435\u043D\u0430 \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u0430 987 000 \u20BD \u043F\u043E \u0437\u0430\u043A\u0430\u0437\u0443 \u0417\u041A-2026-104."
      }
    ],
    ai: createSeedAiState()
  };
}

// server/db.ts
var ConflictError = class extends Error {
  constructor(message, currentVersion) {
    super(message);
    this.name = "ConflictError";
    this.currentVersion = currentVersion;
  }
};
var OwnerExistsError = class extends Error {
  constructor(message = "\u0412\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u0441\u0438\u0441\u0442\u0435\u043C\u044B \u0443\u0436\u0435 \u0441\u043E\u0437\u0434\u0430\u043D. \u041F\u043E\u0432\u0442\u043E\u0440\u043D\u0430\u044F \u0438\u043D\u0438\u0446\u0438\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u044F \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430.") {
    super(message);
    this.code = "OWNER_ALREADY_EXISTS";
    this.name = "OwnerExistsError";
  }
};
var DEFAULT_WORKSPACE_ID = "default-company";
function sha256(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}
function canonicalHash(value) {
  const normalize = (v) => {
    if (Array.isArray(v)) return v.map(normalize);
    if (v && typeof v === "object") {
      const sorted = {};
      for (const key of Object.keys(v).sort()) {
        sorted[key] = normalize(v[key]);
      }
      return sorted;
    }
    return v;
  };
  return sha256(JSON.stringify(normalize(value)));
}
function genId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 10)}`;
}
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, stored) {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}
var REQUIRED_WORKSPACE_ARRAYS = [
  "modules",
  "edges",
  "deals",
  "clients",
  "marketingChannels",
  "products",
  "orders",
  "productionJobs",
  "transactions",
  "employees",
  "tasks",
  "documents",
  "customItems",
  "auditLog"
];
function validateWorkspaceState(candidate) {
  if (!candidate || typeof candidate !== "object") return false;
  const rec = candidate;
  if (!rec.company || typeof rec.company !== "object") return false;
  for (const key of REQUIRED_WORKSPACE_ARRAYS) {
    if (!Array.isArray(rec[key])) return false;
  }
  return true;
}
var CompanyDatabase = class {
  constructor(customPath) {
    this.providerName = "sqlite";
    this.dbPath = customPath || process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), "data", "company-os.sqlite");
    if (this.dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
    this.seedIfEmpty();
  }
  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        version INTEGER NOT NULL DEFAULT 1,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS backups (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        reason TEXT NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS company_memory (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        verification TEXT NOT NULL,
        source TEXT NOT NULL,
        module_id TEXT,
        entity_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memory_ws ON company_memory(workspace_id, kind);

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        module_id TEXT NOT NULL,
        entity_id TEXT,
        responsible_employee_id TEXT,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        next_run_at TEXT NOT NULL,
        last_error TEXT,
        created_at TEXT NOT NULL,
        processed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_events_queue ON events(status, next_run_at);

      CREATE TABLE IF NOT EXISTS workflow_runs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        status TEXT NOT NULL,
        steps_json TEXT NOT NULL,
        error TEXT,
        started_at TEXT NOT NULL,
        completed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_wf_runs_ws ON workflow_runs(workspace_id, started_at DESC);

      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        source TEXT NOT NULL,
        trigger_text TEXT NOT NULL,
        action_type TEXT NOT NULL,
        permission_level TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        reasoning TEXT NOT NULL,
        module_id TEXT NOT NULL,
        target_entity_id TEXT,
        payload_json TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        result_message TEXT,
        executed_once INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        decided_by TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_approvals_ws ON approvals(workspace_id, status);

      CREATE TABLE IF NOT EXISTS immutable_audit (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        initiating_event TEXT NOT NULL,
        target_module TEXT NOT NULL,
        target_entity_id TEXT,
        operation TEXT NOT NULL,
        permission_level TEXT NOT NULL,
        permission_decision TEXT NOT NULL,
        approval_id TEXT,
        payload_hash TEXT,
        status TEXT NOT NULL,
        result_summary TEXT NOT NULL,
        error_message TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_audit_ws ON immutable_audit(workspace_id, timestamp DESC);

      CREATE TRIGGER IF NOT EXISTS trg_immutable_audit_no_update
      BEFORE UPDATE ON immutable_audit
      BEGIN
        SELECT RAISE(ABORT, 'immutable_audit rows cannot be modified');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_immutable_audit_no_delete
      BEFORE DELETE ON immutable_audit
      BEGIN
        SELECT RAISE(ABORT, 'immutable_audit rows cannot be deleted');
      END;

      CREATE TABLE IF NOT EXISTS idempotency_keys (
        key TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS provider_webhooks (
        workspace_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        external_message_id TEXT NOT NULL,
        received_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, channel, external_message_id)
      );

      CREATE TABLE IF NOT EXISTS webhook_quarantine (
        id TEXT PRIMARY KEY,
        channel TEXT NOT NULL,
        external_message_id TEXT NOT NULL,
        sender_external_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        received_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_quarantine_channel ON webhook_quarantine(channel, received_at DESC);

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_owner ON users(role) WHERE role = 'owner';

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS invitations (
        token_hash TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT NOT NULL,
        created_by TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS channel_bindings (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        external_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(workspace_id, channel, external_id)
      );
      CREATE INDEX IF NOT EXISTS idx_bindings_lookup ON channel_bindings(channel, external_id);

      CREATE TABLE IF NOT EXISTS message_deliveries (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        conversation_id TEXT,
        recipient TEXT NOT NULL,
        status TEXT NOT NULL,
        external_message_id TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_deliveries_ext_id ON message_deliveries(external_message_id);
      CREATE INDEX IF NOT EXISTS idx_deliveries_ws ON message_deliveries(workspace_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_deliveries_tenant_ext ON message_deliveries(workspace_id, channel, external_message_id);
    `);
    const pwDef = this.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='provider_webhooks'").get();
    if (pwDef?.sql && !pwDef.sql.includes("PRIMARY KEY (workspace_id, channel, external_message_id)")) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS provider_webhooks_v3 (
          workspace_id TEXT NOT NULL,
          channel TEXT NOT NULL,
          external_message_id TEXT NOT NULL,
          received_at TEXT NOT NULL,
          PRIMARY KEY (workspace_id, channel, external_message_id)
        );
        INSERT OR IGNORE INTO provider_webhooks_v3 (workspace_id, channel, external_message_id, received_at)
        SELECT workspace_id, channel, external_message_id, received_at FROM provider_webhooks;
        DROP TABLE provider_webhooks;
        ALTER TABLE provider_webhooks_v3 RENAME TO provider_webhooks;
      `);
    }
    this.ensureColumn("workspaces", "name", "TEXT NOT NULL DEFAULT '\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F'");
    this.ensureColumn("events", "lease_owner", "TEXT");
    this.ensureColumn("events", "lease_expires_at", "TEXT");
    this.ensureColumn("sessions", "revoked_at", "TEXT");
    const applied = this.db.prepare("SELECT version FROM schema_migrations WHERE version = 3").get();
    if (!applied) {
      this.db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(1, "initial_company_os_schema", (/* @__PURE__ */ new Date()).toISOString());
      this.db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(2, "security_rbac_leasing_approvals_channels_v2", (/* @__PURE__ */ new Date()).toISOString());
      this.db.prepare("INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(3, "p11_tenant_webhooks_quarantine_single_owner_v3", (/* @__PURE__ */ new Date()).toISOString());
    }
  }
  ensureColumn(table, column, definition) {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  seedIfEmpty() {
    const existing = this.db.prepare("SELECT id FROM workspaces WHERE id = ?").get(DEFAULT_WORKSPACE_ID);
    if (existing) return;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const seed = createSeedWorkspace();
    this.db.prepare("INSERT INTO workspaces (id, version, state_json, updated_at) VALUES (?, ?, ?, ?)").run(DEFAULT_WORKSPACE_ID, 1, JSON.stringify(seed), now);
    const initialMemory = [
      {
        kind: "knowledge",
        category: "\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438",
        title: seed.company.name,
        content: `${seed.company.tagline}. \u041E\u0442\u0440\u0430\u0441\u043B\u044C: ${seed.company.industry}. \u0413\u043E\u0440\u043E\u0434: ${seed.company.city}. (\u0422\u0435\u0441\u0442\u043E\u0432\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 MVP)`,
        verification: "confirmed",
        source: "seed:company-profile",
        moduleId: "company",
        entityId: null
      },
      {
        kind: "knowledge",
        category: "\u041A\u043E\u043C\u043C\u0435\u0440\u0447\u0435\u0441\u043A\u0438\u0435 \u0443\u0441\u043B\u043E\u0432\u0438\u044F",
        title: "\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043F\u0440\u0435\u0434\u043E\u043F\u043B\u0430\u0442\u044B \u0438 \u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u0432 \u0446\u0435\u0445",
        content: "\u0417\u0430\u043A\u0443\u043F\u043A\u0430 \u0441\u044B\u0440\u044C\u044F \u0438 \u0437\u0430\u043F\u0443\u0441\u043A \u0437\u0430\u043A\u0430\u0437\u0430 \u0432 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E \u043D\u0435 \u043D\u0430\u0447\u0438\u043D\u0430\u044E\u0442\u0441\u044F \u0431\u0435\u0437 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0430\u0432\u0430\u043D\u0441\u043E\u0432\u043E\u0433\u043E \u043F\u043B\u0430\u0442\u0435\u0436\u0430 \u0432 \u043C\u043E\u0434\u0443\u043B\u0435 \u0424\u0438\u043D\u0430\u043D\u0441\u044B.",
        verification: "confirmed",
        source: "seed:policy",
        moduleId: "finance",
        entityId: null
      },
      {
        kind: "knowledge",
        category: "\u0420\u0435\u0433\u043B\u0430\u043C\u0435\u043D\u0442 \u0441\u0435\u0440\u0432\u0438\u0441\u0430",
        title: "\u042D\u0441\u043A\u0430\u043B\u0430\u0446\u0438\u044F \u0436\u0430\u043B\u043E\u0431 \u0438 \u0441\u043F\u043E\u0440\u043E\u0432",
        content: "\u041B\u044E\u0431\u044B\u0435 \u0436\u0430\u043B\u043E\u0431\u044B, \u043F\u0440\u0435\u0442\u0435\u043D\u0437\u0438\u0438 \u043F\u043E \u0431\u0440\u0430\u043A\u0443, \u0437\u0430\u0434\u0435\u0440\u0436\u043A\u0438 \u043E\u043F\u043B\u0430\u0447\u0435\u043D\u043D\u044B\u0445 \u0437\u0430\u043A\u0430\u0437\u043E\u0432 \u0438 \u0441\u043F\u043E\u0440\u044B \u043F\u043E \u0443\u0441\u043B\u043E\u0432\u0438\u044F\u043C \u0434\u043E\u0433\u043E\u0432\u043E\u0440\u0430 \u0442\u0440\u0435\u0431\u0443\u044E\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E\u0433\u043E \u0443\u0447\u0430\u0441\u0442\u0438\u044F \u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0438\u0442\u0435\u043B\u044F.",
        verification: "confirmed",
        source: "seed:policy",
        moduleId: "clients",
        entityId: null
      },
      {
        kind: "operational",
        category: "\u0422\u0435\u043A\u0443\u0449\u0438\u0435 \u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u044B",
        title: "\u041A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438 \u0417\u041A-2026-105",
        content: "\u0417\u0430\u043A\u0430\u0437 \u0417\u041A-2026-105 (\u041F\u0440\u043E\u043C\u0410\u0433\u0440\u043E \u0423\u0440\u0430\u043B) \u043E\u043F\u043B\u0430\u0447\u0435\u043D \u043F\u043E\u043B\u043D\u043E\u0441\u0442\u044C\u044E; \u0438\u043D\u0436\u0435\u043D\u0435\u0440 \u041E\u0422\u041A \u0415\u043B\u0435\u043D\u0430 \u041A\u0438\u0441\u0435\u043B\u0451\u0432\u0430 \u0432 \u043E\u0442\u043F\u0443\u0441\u043A\u0435 \u2014 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C \u0434\u0443\u0431\u043B\u0451\u0440\u0430.",
        verification: "inferred",
        source: "system:seed-analysis",
        moduleId: "production",
        entityId: "prdjob-2"
      }
    ];
    const insertMem = this.db.prepare(
      `INSERT INTO company_memory
       (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const m of initialMemory) {
      insertMem.run(
        genId("mem"),
        DEFAULT_WORKSPACE_ID,
        m.kind,
        m.category,
        m.title,
        m.content,
        m.verification,
        m.source,
        m.moduleId,
        m.entityId,
        now,
        now
      );
    }
    const insertApr = this.db.prepare(
      `INSERT OR IGNORE INTO approvals
       (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, result_message, executed_once, created_at, updated_at, expires_at, decided_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1e3).toISOString();
    for (const apr of seed.ai.approvals) {
      const payloadObj = apr.payload ?? {};
      insertApr.run(
        apr.id,
        DEFAULT_WORKSPACE_ID,
        apr.source,
        apr.trigger,
        apr.actionType,
        apr.permissionLevel,
        apr.title,
        apr.description,
        apr.reasoning,
        apr.moduleId,
        apr.targetEntityId ?? null,
        JSON.stringify(payloadObj),
        canonicalHash({ actionType: apr.actionType, targetEntityId: apr.targetEntityId ?? null, payload: payloadObj }),
        apr.status,
        apr.resultMessage ?? null,
        0,
        apr.createdAt,
        apr.updatedAt,
        expires,
        null
      );
    }
    this.appendAudit({
      workspaceId: DEFAULT_WORKSPACE_ID,
      actorType: "worker",
      actorId: "system-bootstrap",
      initiatingEvent: "db_migration_seed",
      targetModule: "company",
      targetEntityId: null,
      operation: "seed_workspace",
      permissionLevel: "system",
      permissionDecision: "auto",
      approvalId: null,
      payloadHash: null,
      status: "ok",
      resultSummary: "\u0411\u0430\u0437\u0430 \u0434\u0430\u043D\u043D\u044B\u0445 SQLite \u0438\u043D\u0438\u0446\u0438\u0430\u043B\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u043D\u0430 \u0442\u0435\u0441\u0442\u043E\u0432\u043E\u0439 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u044C\u044E \xAB\u0412\u0435\u043A\u0442\u043E\u0440 \u0413\u0440\u0443\u043F\u043F\xBB.",
      errorMessage: null
    });
  }
  close() {
    this.db.close();
  }
  checkHealth() {
    try {
      const row = this.db.prepare("SELECT version FROM workspaces WHERE id = ?").get(DEFAULT_WORKSPACE_ID);
      const bkp = this.db.prepare("SELECT COUNT(*) as cnt FROM backups WHERE workspace_id = ?").get(DEFAULT_WORKSPACE_ID);
      return {
        ok: true,
        provider: "SQLite (server-side WAL)",
        path: this.dbPath === ":memory:" ? ":memory:" : path.basename(this.dbPath),
        version: row?.version ?? 0,
        backupsCount: Number(bkp?.cnt ?? 0)
      };
    } catch (err) {
      return {
        ok: false,
        provider: "SQLite (server-side WAL)",
        path: path.basename(this.dbPath),
        version: 0,
        backupsCount: 0,
        error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 SQLite"
      };
    }
  }
  // --- Workspace with Optimistic Concurrency & Backups ---
  workspaceExists(workspaceId) {
    const row = this.db.prepare("SELECT 1 as ok FROM workspaces WHERE id = ?").get(workspaceId);
    return Boolean(row);
  }
  listActiveWorkspaceIds() {
    const rows = this.db.prepare("SELECT id FROM workspaces ORDER BY id ASC").all();
    return rows.map((r) => String(r.id));
  }
  getWorkspace(workspaceId = DEFAULT_WORKSPACE_ID) {
    const row = this.db.prepare("SELECT id, version, state_json, updated_at FROM workspaces WHERE id = ?").get(workspaceId);
    if (!row) {
      throw new Error(`\u0420\u0430\u0431\u043E\u0447\u0430\u044F \u043E\u0431\u043B\u0430\u0441\u0442\u044C ${workspaceId} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.`);
    }
    const state = JSON.parse(row.state_json);
    state.ai = {
      ...state.ai,
      approvals: this.listApprovals(workspaceId).map(toFrontendApproval)
    };
    return {
      workspaceId: row.id,
      version: row.version,
      state,
      updatedAt: row.updated_at
    };
  }
  saveWorkspace(state, expectedVersion, workspaceId = DEFAULT_WORKSPACE_ID) {
    if (!validateWorkspaceState(state)) {
      throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0430 WorkspaceState.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const authoritativeApprovals = this.listApprovals(workspaceId).map(toFrontendApproval);
    const payload = {
      ...state,
      ai: {
        ...state.ai,
        approvals: authoritativeApprovals
      },
      lastUpdatedAt: now
    };
    const current = this.db.prepare("SELECT version FROM workspaces WHERE id = ?").get(workspaceId);
    if (!current) {
      this.db.prepare("INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES (?, ?, ?, ?, ?)").run(workspaceId, (state.company.name || "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F").slice(0, 120), 1, JSON.stringify(payload), now);
      return { workspaceId, version: 1, state: payload, updatedAt: now };
    }
    if (typeof expectedVersion === "number" && current.version !== expectedVersion) {
      throw new ConflictError(
        `\u041A\u043E\u043D\u0444\u043B\u0438\u043A\u0442 \u0432\u0435\u0440\u0441\u0438\u0439: \u043E\u0436\u0438\u0434\u0430\u043B\u0430\u0441\u044C \u0432\u0435\u0440\u0441\u0438\u044F ${expectedVersion}, \u0432 \u0431\u0430\u0437\u0435 \u0443\u0436\u0435 ${current.version}. \u041E\u0431\u043D\u043E\u0432\u0438\u0442\u0435 \u0434\u0430\u043D\u043D\u044B\u0435.`,
        current.version
      );
    }
    const nextVersion = current.version + 1;
    this.db.prepare("UPDATE workspaces SET name = ?, version = ?, state_json = ?, updated_at = ? WHERE id = ?").run((state.company.name || "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F").slice(0, 120), nextVersion, JSON.stringify(payload), now, workspaceId);
    return { workspaceId, version: nextVersion, state: payload, updatedAt: now };
  }
  ensureWorkspace(workspaceId, name, useEmptySeed = false) {
    const existing = this.db.prepare("SELECT id FROM workspaces WHERE id = ?").get(workspaceId);
    if (existing) return this.getWorkspace(workspaceId);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const seed = createSeedWorkspace();
    if (useEmptySeed) {
      seed.company.name = name;
      seed.deals = [];
      seed.clients = [];
      seed.orders = [];
      seed.productionJobs = [];
      seed.transactions = [];
      seed.tasks = [];
      seed.documents = [];
      seed.ai.conversations = [];
      seed.ai.events = [];
      seed.ai.approvals = [];
      seed.ai.agentAuditLog = [];
      seed.ai.chatHistory = [];
    } else {
      seed.company.name = name;
    }
    this.db.prepare("INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES (?, ?, 1, ?, ?)").run(workspaceId, name.slice(0, 120), JSON.stringify(seed), now);
    return this.getWorkspace(workspaceId);
  }
  createBackup(reason, workspaceId = DEFAULT_WORKSPACE_ID) {
    const current = this.db.prepare("SELECT version, state_json FROM workspaces WHERE id = ?").get(workspaceId);
    if (!current) {
      throw new Error("\u041D\u0435\u0442 \u0434\u0430\u043D\u043D\u044B\u0445 \u0434\u043B\u044F \u0440\u0435\u0437\u0435\u0440\u0432\u043D\u043E\u0439 \u043A\u043E\u043F\u0438\u0438.");
    }
    const id = genId("bkp");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.db.prepare("INSERT INTO backups (id, workspace_id, version, reason, state_json, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, workspaceId, current.version, reason.slice(0, 160), current.state_json, now);
    return { id, workspaceId, version: current.version, createdAt: now, reason };
  }
  listBackups(workspaceId = DEFAULT_WORKSPACE_ID, limit = 30) {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = this.db.prepare("SELECT id, version, reason, length(state_json) as size_bytes, created_at FROM backups WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?").all(workspaceId, safeLimit);
    return rows.map((r) => ({
      id: r.id,
      workspaceId,
      version: r.version,
      reason: r.reason,
      sizeBytes: Number(r.size_bytes ?? 0),
      createdAt: r.created_at
    }));
  }
  importWorkspaceWithBackup(rawState, actorId, workspaceId = DEFAULT_WORKSPACE_ID) {
    if (!validateWorkspaceState(rawState)) {
      throw new Error("\u0418\u043C\u043F\u043E\u0440\u0442\u0438\u0440\u0443\u0435\u043C\u044B\u0439 JSON \u043D\u0435 \u0441\u043E\u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u0441\u0445\u0435\u043C\u0435 WorkspaceState.");
    }
    this.createBackup("\u041F\u0435\u0440\u0435\u0434 \u0438\u043C\u043F\u043E\u0440\u0442\u043E\u043C/\u043C\u0438\u0433\u0440\u0430\u0446\u0438\u0435\u0439 JSON", workspaceId);
    const saved = this.saveWorkspace(rawState, void 0, workspaceId);
    this.appendAudit({
      workspaceId,
      actorType: "user",
      actorId,
      initiatingEvent: "workspace_import",
      targetModule: "company",
      targetEntityId: null,
      operation: "import_workspace",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: null,
      payloadHash: canonicalHash({ version: saved.version, company: rawState.company.name }),
      status: "ok",
      resultSummary: `\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 \u0438\u043C\u043F\u043E\u0440\u0442 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 (\u0432\u0435\u0440\u0441\u0438\u044F ${saved.version}) \u0441 \u043F\u0440\u0435\u0434\u0432\u0430\u0440\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u043C \u0431\u044D\u043A\u0430\u043F\u043E\u043C.`,
      errorMessage: null
    });
    return saved;
  }
  resetWorkspaceWithBackup(actorId, workspaceId = DEFAULT_WORKSPACE_ID) {
    this.createBackup("\u041F\u0435\u0440\u0435\u0434 \u0441\u0431\u0440\u043E\u0441\u043E\u043C \u043A \u0442\u0435\u0441\u0442\u043E\u0432\u044B\u043C \u0434\u0430\u043D\u043D\u044B\u043C", workspaceId);
    const seed = createSeedWorkspace();
    const saved = this.saveWorkspace(seed, void 0, workspaceId);
    this.appendAudit({
      workspaceId,
      actorType: "user",
      actorId,
      initiatingEvent: "workspace_reset",
      targetModule: "company",
      targetEntityId: null,
      operation: "reset_to_demo",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: null,
      payloadHash: null,
      status: "ok",
      resultSummary: `\u0421\u0431\u0440\u043E\u0441 \u043A \u0442\u0435\u0441\u0442\u043E\u0432\u044B\u043C \u0434\u0430\u043D\u043D\u044B\u043C (\u0441\u043E\u0437\u0434\u0430\u043D \u0431\u044D\u043A\u0430\u043F \u043F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0435\u0439 \u0432\u0435\u0440\u0441\u0438\u0438). \u041D\u043E\u0432\u0430\u044F \u0432\u0435\u0440\u0441\u0438\u044F: ${saved.version}.`,
      errorMessage: null
    });
    return saved;
  }
  // --- Company Knowledge & Long-Term Memory ---
  listMemory(params = {}) {
    const wsId = params.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const clauses = ["workspace_id = ?"];
    const args = [wsId];
    if (params.kind) {
      clauses.push("kind = ?");
      args.push(params.kind);
    }
    if (params.moduleId) {
      clauses.push("module_id = ?");
      args.push(params.moduleId);
    }
    if (params.entityId) {
      clauses.push("entity_id = ?");
      args.push(params.entityId);
    }
    const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
    const q = params.query?.trim().toLowerCase() || "";
    const sqlLimit = q ? 200 : limit;
    args.push(sqlLimit);
    const rows = this.db.prepare(
      `SELECT * FROM company_memory WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT ?`
    ).all(...args);
    const mapped = rows.map(mapMemoryRow);
    if (!q) return mapped;
    return mapped.filter(
      (rec) => rec.title.toLowerCase().includes(q) || rec.content.toLowerCase().includes(q) || rec.category.toLowerCase().includes(q)
    ).slice(0, limit);
  }
  retrieveRelevantMemory(question, workspaceId = DEFAULT_WORKSPACE_ID, limit = 8) {
    const tokens = question.toLowerCase().split(/[^a-zа-яё0-9]+/i).filter((t) => t.length >= 3).slice(0, 8);
    const all = this.listMemory({ workspaceId, limit: 100 });
    if (tokens.length === 0) return all.slice(0, limit);
    const scored = all.map((rec) => {
      const hay = `${rec.title} ${rec.content} ${rec.category} ${rec.moduleId ?? ""}`.toLowerCase();
      let score = rec.verification === "confirmed" ? 1 : 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 2;
      }
      return { rec, score };
    });
    return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.rec);
  }
  createMemory(input) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const id = genId("mem");
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    this.db.prepare(
      `INSERT INTO company_memory
         (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      wsId,
      input.kind,
      input.category.trim().slice(0, 80),
      input.title.trim().slice(0, 180),
      input.content.trim().slice(0, 3e3),
      input.verification,
      input.source.trim().slice(0, 120),
      input.moduleId ?? null,
      input.entityId ?? null,
      now,
      now
    );
    const row = this.db.prepare("SELECT * FROM company_memory WHERE id = ?").get(id);
    return mapMemoryRow(row);
  }
  updateMemory(id, patch, workspaceId = DEFAULT_WORKSPACE_ID) {
    const existing = this.db.prepare("SELECT * FROM company_memory WHERE id = ? AND workspace_id = ?").get(id, workspaceId);
    if (!existing) return null;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.db.prepare(
      `UPDATE company_memory
         SET title = ?, content = ?, category = ?, verification = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`
    ).run(
      (patch.title ?? String(existing.title)).trim().slice(0, 180),
      (patch.content ?? String(existing.content)).trim().slice(0, 3e3),
      (patch.category ?? String(existing.category)).trim().slice(0, 80),
      patch.verification ?? String(existing.verification),
      now,
      id,
      workspaceId
    );
    return mapMemoryRow(
      this.db.prepare("SELECT * FROM company_memory WHERE id = ? AND workspace_id = ?").get(id, workspaceId)
    );
  }
  deleteMemory(id, workspaceId = DEFAULT_WORKSPACE_ID) {
    const res = this.db.prepare("DELETE FROM company_memory WHERE id = ? AND workspace_id = ?").run(id, workspaceId);
    return Number(res.changes ?? 0) > 0;
  }
  // --- Persistent Event Queue ---
  enqueueEvent(input) {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const idemKey = input.idempotencyKey?.trim() || `${wsId}:${input.type}:${input.entityId ?? "none"}:${canonicalHash({ title: input.title, payload: input.payload ?? {} }).slice(0, 16)}`;
    const existing = this.db.prepare("SELECT * FROM events WHERE idempotency_key = ?").get(idemKey);
    if (existing) {
      return { event: mapEventRow(existing), deduplicated: true };
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const id = genId("evt");
    this.db.prepare(
      `INSERT INTO events
         (id, workspace_id, idempotency_key, type, severity, title, description, module_id, entity_id, responsible_employee_id, payload_json, status, attempts, max_attempts, next_run_at, last_error, created_at, processed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, NULL, ?, NULL)`
    ).run(
      id,
      wsId,
      idemKey,
      input.type,
      input.severity,
      input.title.trim().slice(0, 200),
      input.description.trim().slice(0, 2e3),
      input.moduleId,
      input.entityId ?? null,
      input.responsibleEmployeeId ?? null,
      JSON.stringify(input.payload ?? {}),
      input.maxAttempts ?? 3,
      now,
      now
    );
    const created = this.db.prepare("SELECT * FROM events WHERE id = ?").get(id);
    return { event: mapEventRow(created), deduplicated: false };
  }
  recoverStuckEvents(nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    const res = this.db.prepare(
      `UPDATE events
         SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL
         WHERE status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)`
    ).run(nowIso);
    return Number(res.changes ?? 0);
  }
  claimNextPendingEvent(nowIso = (/* @__PURE__ */ new Date()).toISOString(), leaseOwner = "local-worker", leaseMs = 12e4) {
    const candidate = this.db.prepare(
      `SELECT * FROM events
         WHERE (status = 'pending' AND next_run_at <= ?)
            OR (status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?)
         ORDER BY created_at ASC LIMIT 1`
    ).get(nowIso, nowIso);
    if (!candidate) return null;
    const id = String(candidate.id);
    const leaseExpires = new Date(Date.now() + leaseMs).toISOString();
    const res = this.db.prepare(
      `UPDATE events
         SET status = 'processing', attempts = attempts + 1, lease_owner = ?, lease_expires_at = ?
         WHERE id = ? AND (status = 'pending' OR (status = 'processing' AND lease_expires_at <= ?))`
    ).run(leaseOwner, leaseExpires, id, nowIso);
    if (Number(res.changes ?? 0) === 0) return null;
    const updated = this.db.prepare("SELECT * FROM events WHERE id = ?").get(id);
    return mapEventRow(updated);
  }
  completeEvent(id) {
    this.db.prepare(
      "UPDATE events SET status = 'completed', processed_at = ?, last_error = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = ?"
    ).run((/* @__PURE__ */ new Date()).toISOString(), id);
  }
  failEvent(id, errorMessage) {
    const row = this.db.prepare("SELECT attempts, max_attempts FROM events WHERE id = ?").get(id);
    if (!row) return "dead_letter";
    const exhausted = row.attempts >= row.max_attempts;
    const nextStatus = exhausted ? "dead_letter" : "pending";
    const backoffMs = Math.min(6e4, 5e3 * Math.pow(2, Math.max(0, row.attempts - 1)));
    const nextRunAt = new Date(Date.now() + backoffMs).toISOString();
    this.db.prepare("UPDATE events SET status = ?, last_error = ?, next_run_at = ?, lease_owner = NULL, lease_expires_at = NULL WHERE id = ?").run(nextStatus, errorMessage.slice(0, 600), nextRunAt, id);
    return nextStatus;
  }
  listEvents(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50) {
    const rows = this.db.prepare("SELECT * FROM events WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?").all(workspaceId, Math.min(Math.max(limit, 1), 200));
    return rows.map(mapEventRow);
  }
  getEventById(id) {
    const row = this.db.prepare("SELECT * FROM events WHERE id = ?").get(id);
    return row ? mapEventRow(row) : null;
  }
  getQueueStats(workspaceId = DEFAULT_WORKSPACE_ID) {
    const counts = this.db.prepare(
      `SELECT status, COUNT(*) as cnt FROM events WHERE workspace_id = ? GROUP BY status`
    ).all(workspaceId);
    const map = new Map(counts.map((c) => [c.status, Number(c.cnt)]));
    const last = this.db.prepare("SELECT processed_at FROM events WHERE workspace_id = ? AND status = 'completed' ORDER BY processed_at DESC LIMIT 1").get(workspaceId);
    return {
      pending: map.get("pending") ?? 0,
      processing: map.get("processing") ?? 0,
      completed: map.get("completed") ?? 0,
      deadLetter: map.get("dead_letter") ?? 0,
      lastProcessedAt: last?.processed_at ?? null
    };
  }
  // --- Workflow Runs ---
  recordWorkflowRun(run) {
    const id = genId("wfr");
    this.db.prepare(
      `INSERT INTO workflow_runs
         (id, workspace_id, event_id, rule_id, rule_name, status, steps_json, error, started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      run.workspaceId,
      run.eventId,
      run.ruleId,
      run.ruleName,
      run.status,
      JSON.stringify(run.steps),
      run.error,
      run.startedAt,
      run.completedAt
    );
    return { id, ...run };
  }
  listWorkflowRuns(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50) {
    const rows = this.db.prepare("SELECT * FROM workflow_runs WHERE workspace_id = ? ORDER BY started_at DESC LIMIT ?").all(workspaceId, Math.min(Math.max(limit, 1), 200));
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      eventId: String(r.event_id),
      ruleId: String(r.rule_id),
      ruleName: String(r.rule_name),
      status: String(r.status),
      steps: JSON.parse(String(r.steps_json)),
      error: r.error ? String(r.error) : null,
      startedAt: String(r.started_at),
      completedAt: r.completed_at ? String(r.completed_at) : null
    }));
  }
  // --- Bound, Single-Use Approvals ---
  createApproval(input) {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const expires = new Date(Date.now() + (input.ttlHours ?? 72) * 60 * 60 * 1e3).toISOString();
    const payload = input.payload ?? {};
    const payloadHash = canonicalHash({
      actionType: input.actionType,
      targetEntityId: input.targetEntityId ?? null,
      payload
    });
    const id = genId("apr");
    this.db.prepare(
      `INSERT INTO approvals
         (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, result_message, executed_once, created_at, updated_at, expires_at, decided_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, 0, ?, ?, ?, NULL)`
    ).run(
      id,
      wsId,
      input.source,
      input.trigger.slice(0, 180),
      input.actionType,
      input.permissionLevel,
      input.title.slice(0, 220),
      input.description.slice(0, 2e3),
      input.reasoning.slice(0, 2e3),
      input.moduleId,
      input.targetEntityId ?? null,
      JSON.stringify(payload),
      payloadHash,
      now,
      now,
      expires
    );
    return this.getApproval(id);
  }
  getApproval(id, workspaceId) {
    const row = workspaceId ? this.db.prepare("SELECT * FROM approvals WHERE id = ? AND workspace_id = ?").get(id, workspaceId) : this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(id);
    return row ? mapApprovalRow(row) : null;
  }
  listApprovals(workspaceId = DEFAULT_WORKSPACE_ID, status) {
    const rows = status && status !== "all" ? this.db.prepare("SELECT * FROM approvals WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC LIMIT 200").all(workspaceId, status) : this.db.prepare("SELECT * FROM approvals WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200").all(workspaceId);
    return rows.map(mapApprovalRow);
  }
  markApprovalStatus(params) {
    const setExec = params.executedOnce ? 1 : 0;
    const expectedList = Array.isArray(params.expectedStatus) ? params.expectedStatus : [params.expectedStatus];
    if (expectedList.length === 0) return false;
    const statusPlaceholders = expectedList.map(() => "?").join(", ");
    const res = params.workspaceId ? this.db.prepare(
      `UPDATE approvals
             SET status = ?, result_message = ?, decided_by = ?, executed_once = CASE WHEN ? = 1 THEN 1 ELSE executed_once END, updated_at = ?
             WHERE id = ? AND workspace_id = ? AND status IN (${statusPlaceholders})`
    ).run(
      params.nextStatus,
      params.resultMessage.slice(0, 1e3),
      params.decidedBy,
      setExec,
      (/* @__PURE__ */ new Date()).toISOString(),
      params.id,
      params.workspaceId,
      ...expectedList
    ) : this.db.prepare(
      `UPDATE approvals
             SET status = ?, result_message = ?, decided_by = ?, executed_once = CASE WHEN ? = 1 THEN 1 ELSE executed_once END, updated_at = ?
             WHERE id = ? AND status IN (${statusPlaceholders})`
    ).run(
      params.nextStatus,
      params.resultMessage.slice(0, 1e3),
      params.decidedBy,
      setExec,
      (/* @__PURE__ */ new Date()).toISOString(),
      params.id,
      ...expectedList
    );
    return Number(res.changes ?? 0) === 1;
  }
  /**
   * Atomically claims a pending approval for execution so concurrent clicks cannot execute twice.
   * Transitions: pending -> executing (and locks executed_once = 1).
   */
  claimApprovalForExecution(id, workspaceId, decidedBy) {
    const res = this.db.prepare(
      `UPDATE approvals
         SET status = 'executing', decided_by = ?, executed_once = 1, result_message = '\u0412\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F...', updated_at = ?
         WHERE id = ? AND workspace_id = ? AND status = 'pending' AND executed_once = 0`
    ).run(decidedBy, (/* @__PURE__ */ new Date()).toISOString(), id, workspaceId);
    return Number(res.changes ?? 0) === 1;
  }
  finalizeApprovalExecution(params) {
    const res = this.db.prepare(
      `UPDATE approvals
         SET status = ?, result_message = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ? AND status = 'executing'`
    ).run(params.finalStatus, params.resultMessage.slice(0, 1e3), (/* @__PURE__ */ new Date()).toISOString(), params.id, params.workspaceId);
    return Number(res.changes ?? 0) === 1;
  }
  resolveManualRecovery(params) {
    const res = this.db.prepare(
      `UPDATE approvals
         SET status = ?, result_message = ?, decided_by = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ? AND status IN ('failed', 'requires_manual_recovery')`
    ).run(
      params.resolution,
      `[\u0420\u0443\u0447\u043D\u043E\u0435 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435] ${params.note}`.slice(0, 1e3),
      params.resolvedBy,
      (/* @__PURE__ */ new Date()).toISOString(),
      params.id,
      params.workspaceId
    );
    return Number(res.changes ?? 0) === 1;
  }
  /**
   * Moves approvals left stuck in `executing` (e.g. crash mid-execution) into
   * `requires_manual_recovery` so they are never falsely marked `completed` and require explicit admin review.
   */
  recoverStuckExecutingApprovals(staleBeforeIso = (/* @__PURE__ */ new Date()).toISOString(), workspaceId) {
    const res = workspaceId ? this.db.prepare(
      `UPDATE approvals
             SET status = 'requires_manual_recovery',
                 result_message = '\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u0435\u0440\u0432\u0430\u043D\u043E \u0441\u0431\u043E\u0435\u043C \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u0430 (\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0440\u0443\u0447\u043D\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430).',
                 updated_at = ?
             WHERE workspace_id = ? AND status = 'executing' AND updated_at <= ?`
    ).run((/* @__PURE__ */ new Date()).toISOString(), workspaceId, staleBeforeIso) : this.db.prepare(
      `UPDATE approvals
             SET status = 'requires_manual_recovery',
                 result_message = '\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u0435\u0440\u0432\u0430\u043D\u043E \u0441\u0431\u043E\u0435\u043C \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u0430 (\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0440\u0443\u0447\u043D\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430).',
                 updated_at = ?
             WHERE status = 'executing' AND updated_at <= ?`
    ).run((/* @__PURE__ */ new Date()).toISOString(), staleBeforeIso);
    return Number(res.changes ?? 0);
  }
  // --- Immutable Audit Log (append-only) ---
  appendAudit(entry) {
    const id = genId("iaud");
    const timestamp = (/* @__PURE__ */ new Date()).toISOString();
    this.db.prepare(
      `INSERT INTO immutable_audit
         (id, workspace_id, timestamp, actor_type, actor_id, initiating_event, target_module, target_entity_id, operation, permission_level, permission_decision, approval_id, payload_hash, status, result_summary, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      entry.workspaceId,
      timestamp,
      entry.actorType,
      entry.actorId,
      entry.initiatingEvent.slice(0, 200),
      entry.targetModule,
      entry.targetEntityId,
      entry.operation,
      entry.permissionLevel,
      entry.permissionDecision,
      entry.approvalId,
      entry.payloadHash,
      entry.status,
      entry.resultSummary.slice(0, 1e3),
      entry.errorMessage ? entry.errorMessage.slice(0, 1e3) : null
    );
    return { id, timestamp, ...entry };
  }
  listAudit(workspaceId = DEFAULT_WORKSPACE_ID, limit = 100) {
    const rows = this.db.prepare("SELECT * FROM immutable_audit WHERE workspace_id = ? ORDER BY timestamp DESC LIMIT ?").all(workspaceId, Math.min(Math.max(limit, 1), 300));
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      timestamp: String(r.timestamp),
      actorType: String(r.actor_type),
      actorId: String(r.actor_id),
      initiatingEvent: String(r.initiating_event),
      targetModule: String(r.target_module),
      targetEntityId: r.target_entity_id ? String(r.target_entity_id) : null,
      operation: String(r.operation),
      permissionLevel: String(r.permission_level),
      permissionDecision: String(r.permission_decision),
      approvalId: r.approval_id ? String(r.approval_id) : null,
      payloadHash: r.payload_hash ? String(r.payload_hash) : null,
      status: String(r.status),
      resultSummary: String(r.result_summary),
      errorMessage: r.error_message ? String(r.error_message) : null
    }));
  }
  // --- Idempotency & Webhook Deduplication ---
  getIdempotencyResult(key, workspaceId) {
    const row = workspaceId ? this.db.prepare("SELECT result_json FROM idempotency_keys WHERE key = ? AND workspace_id = ?").get(key, workspaceId) : this.db.prepare("SELECT result_json FROM idempotency_keys WHERE key = ?").get(key);
    return row ? JSON.parse(row.result_json) : null;
  }
  storeIdempotencyResult(key, workspaceId, result) {
    this.db.prepare("INSERT OR IGNORE INTO idempotency_keys (key, workspace_id, result_json, created_at) VALUES (?, ?, ?, ?)").run(key, workspaceId, JSON.stringify(result), (/* @__PURE__ */ new Date()).toISOString());
  }
  registerWebhookMessage(externalMessageId, channel, workspaceId = DEFAULT_WORKSPACE_ID) {
    const res = this.db.prepare("INSERT OR IGNORE INTO provider_webhooks (workspace_id, channel, external_message_id, received_at) VALUES (?, ?, ?, ?)").run(workspaceId, channel, externalMessageId, (/* @__PURE__ */ new Date()).toISOString());
    return Number(res.changes ?? 0) === 1;
  }
  quarantineWebhookMessage(input) {
    const id = genId("wq");
    const receivedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.db.prepare(
      `INSERT INTO webhook_quarantine (id, channel, external_message_id, sender_external_id, reason, payload_json, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.channel,
      input.externalMessageId.slice(0, 200),
      input.senderExternalId.slice(0, 200),
      input.reason.slice(0, 160),
      JSON.stringify(input.payload ?? {}),
      receivedAt
    );
    return {
      id,
      channel: input.channel,
      externalMessageId: input.externalMessageId,
      senderExternalId: input.senderExternalId,
      reason: input.reason,
      payload: input.payload,
      receivedAt
    };
  }
  listWebhookQuarantine(limit = 50) {
    const rows = this.db.prepare("SELECT * FROM webhook_quarantine ORDER BY received_at DESC LIMIT ?").all(Math.min(Math.max(limit, 1), 200));
    return rows.map((r) => ({
      id: String(r.id),
      channel: String(r.channel),
      externalMessageId: String(r.external_message_id),
      senderExternalId: String(r.sender_external_id),
      reason: String(r.reason),
      payload: JSON.parse(String(r.payload_json)),
      receivedAt: String(r.received_at)
    }));
  }
  // --- Channel Bindings & Message Delivery Tracking ---
  bindChannelClient(workspaceId, channel, externalId, clientId) {
    this.db.prepare(
      `INSERT INTO channel_bindings (id, workspace_id, channel, external_id, client_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, channel, external_id) DO UPDATE SET client_id = excluded.client_id`
    ).run(genId("chb"), workspaceId, channel, externalId.trim(), clientId, (/* @__PURE__ */ new Date()).toISOString());
  }
  findClientByChannelExternalId(channel, externalId, workspaceId) {
    if (workspaceId) {
      const row = this.db.prepare("SELECT workspace_id, client_id FROM channel_bindings WHERE workspace_id = ? AND channel = ? AND external_id = ?").get(workspaceId, channel, externalId.trim());
      return row ? { workspaceId: row.workspace_id, clientId: row.client_id } : null;
    }
    const rows = this.db.prepare("SELECT workspace_id, client_id FROM channel_bindings WHERE channel = ? AND external_id = ? LIMIT 2").all(channel, externalId.trim());
    if (rows.length !== 1) return null;
    return { workspaceId: rows[0].workspace_id, clientId: rows[0].client_id };
  }
  resolveWebhookTarget(params) {
    if (params.explicitWorkspaceId) {
      if (!this.workspaceExists(params.explicitWorkspaceId)) {
        return { resolved: false, reason: "unknown_workspace" };
      }
      const binding = this.findClientByChannelExternalId(
        params.channel,
        params.senderExternalId,
        params.explicitWorkspaceId
      );
      if (binding) {
        if (params.payloadClientId && params.payloadClientId !== binding.clientId) {
          return { resolved: false, reason: "client_mismatch" };
        }
        return {
          resolved: true,
          workspaceId: binding.workspaceId,
          clientId: binding.clientId,
          matchedBinding: true
        };
      }
      if (params.payloadClientId) {
        const ws = this.getWorkspace(params.explicitWorkspaceId).state;
        const ownsClient = ws.clients.some((c) => c.id === params.payloadClientId);
        if (!ownsClient) {
          return { resolved: false, reason: "client_mismatch" };
        }
        return {
          resolved: true,
          workspaceId: params.explicitWorkspaceId,
          clientId: params.payloadClientId,
          matchedBinding: false
        };
      }
      return { resolved: false, reason: "unbound_external_sender" };
    }
    const matches = this.db.prepare("SELECT workspace_id, client_id FROM channel_bindings WHERE channel = ? AND external_id = ? LIMIT 2").all(params.channel, params.senderExternalId.trim());
    if (matches.length === 0) {
      return { resolved: false, reason: "unbound_external_sender" };
    }
    if (matches.length > 1) {
      return { resolved: false, reason: "ambiguous_multi_tenant_sender" };
    }
    if (params.payloadClientId && params.payloadClientId !== matches[0].client_id) {
      return { resolved: false, reason: "client_mismatch" };
    }
    return {
      resolved: true,
      workspaceId: matches[0].workspace_id,
      clientId: matches[0].client_id,
      matchedBinding: true
    };
  }
  listChannelBindings(workspaceId) {
    const rows = this.db.prepare("SELECT id, channel, external_id, client_id, created_at FROM channel_bindings WHERE workspace_id = ? ORDER BY created_at DESC").all(workspaceId);
    return rows.map((r) => ({ id: r.id, channel: r.channel, externalId: r.external_id, clientId: r.client_id, createdAt: r.created_at }));
  }
  recordMessageDelivery(input) {
    const id = genId("dlv");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.db.prepare(
      `INSERT INTO message_deliveries (id, workspace_id, channel, conversation_id, recipient, status, external_message_id, error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, input.workspaceId, input.channel, input.conversationId, input.recipient, input.status, input.externalMessageId, input.error, now, now);
    return { id, ...input, createdAt: now, updatedAt: now };
  }
  updateDeliveryStatusByExternalId(params) {
    const extId = params.externalMessageId.trim();
    if (!extId) return { updated: false, reason: "not_found" };
    let targetWs = params.workspaceId;
    if (!targetWs) {
      const owners = this.db.prepare("SELECT DISTINCT workspace_id FROM message_deliveries WHERE channel = ? AND external_message_id = ? LIMIT 2").all(params.channel, extId);
      if (owners.length === 0) return { updated: false, reason: "not_found" };
      if (owners.length > 1) return { updated: false, reason: "ambiguous_workspace" };
      targetWs = owners[0].workspace_id;
    }
    const res = this.db.prepare(
      `UPDATE message_deliveries
         SET status = ?, error = COALESCE(?, error), updated_at = ?
         WHERE workspace_id = ? AND channel = ? AND external_message_id = ?`
    ).run(params.status, params.error ?? null, (/* @__PURE__ */ new Date()).toISOString(), targetWs, params.channel, extId);
    return Number(res.changes ?? 0) > 0 ? { updated: true, workspaceId: targetWs, reason: "updated" } : { updated: false, reason: "not_found" };
  }
  listMessageDeliveries(workspaceId, limit = 50) {
    const rows = this.db.prepare("SELECT * FROM message_deliveries WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?").all(workspaceId, Math.min(Math.max(limit, 1), 200));
    return rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      channel: String(r.channel),
      conversationId: r.conversation_id ? String(r.conversation_id) : null,
      recipient: String(r.recipient),
      status: String(r.status),
      externalMessageId: r.external_message_id ? String(r.external_message_id) : null,
      error: r.error ? String(r.error) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    }));
  }
  // --- Auth Users & Sessions ---
  countUsers() {
    const row = this.db.prepare("SELECT COUNT(*) as cnt FROM users").get();
    return Number(row.cnt ?? 0);
  }
  claimFirstOwner(input) {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const email = input.email.trim().toLowerCase();
    const cleanName = input.name.trim().slice(0, 120);
    const id = genId("usr");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const passwordHash = hashPassword(input.password);
    const sessionToken = crypto.randomBytes(32).toString("hex");
    const sessionHash = sha256(sessionToken);
    const sessionExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1e3).toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const countRow = this.db.prepare("SELECT COUNT(*) as cnt FROM users").get();
      if (Number(countRow.cnt ?? 0) > 0) {
        throw new OwnerExistsError();
      }
      const existingWs = this.db.prepare("SELECT id FROM workspaces WHERE id = ?").get(wsId);
      if (!existingWs) {
        const seed = createSeedWorkspace();
        seed.company.name = (input.companyName || "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F").slice(0, 120);
        this.db.prepare("INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES (?, ?, 1, ?, ?)").run(wsId, seed.company.name, JSON.stringify(seed), now);
      } else if (input.companyName?.trim()) {
        const snap = this.db.prepare("SELECT state_json FROM workspaces WHERE id = ?").get(wsId);
        const st = JSON.parse(snap.state_json);
        st.company.name = input.companyName.trim().slice(0, 120);
        this.db.prepare("UPDATE workspaces SET name = ?, state_json = ?, updated_at = ? WHERE id = ?").run(st.company.name, JSON.stringify(st), now, wsId);
      }
      this.db.prepare("INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, email, cleanName, "owner", wsId, passwordHash, now);
      this.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(sessionHash, id, sessionExpires, now);
      this.db.exec("COMMIT");
      return {
        user: { id, email, name: cleanName, role: "owner", workspaceId: wsId, createdAt: now },
        token: sessionToken
      };
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
      }
      if (err instanceof Error && err.message.includes("idx_users_single_owner")) {
        throw new OwnerExistsError();
      }
      throw err;
    }
  }
  createUser(input) {
    const email = input.email.trim().toLowerCase();
    const id = genId("usr");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    this.db.prepare("INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, email, input.name.trim().slice(0, 120), input.role, wsId, hashPassword(input.password), now);
    return { id, email, name: input.name.trim(), role: input.role, workspaceId: wsId, createdAt: now };
  }
  authenticateUser(email, password) {
    const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.trim().toLowerCase());
    if (!row) return null;
    if (!verifyPassword(password, String(row.password_hash))) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role),
      workspaceId: String(row.workspace_id),
      createdAt: String(row.created_at)
    };
  }
  createSession(userId) {
    const token = crypto.randomBytes(32).toString("hex");
    const tokenHash = sha256(token);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1e3).toISOString();
    this.db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(tokenHash, userId, expires, now);
    return token;
  }
  listUsersByWorkspace(workspaceId) {
    const rows = this.db.prepare("SELECT id, email, name, role, workspace_id, created_at FROM users WHERE workspace_id = ? ORDER BY created_at ASC").all(workspaceId);
    return rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      name: String(r.name),
      role: String(r.role),
      workspaceId: String(r.workspace_id),
      createdAt: String(r.created_at)
    }));
  }
  updateUserRole(userId, workspaceId, nextRole) {
    const res = this.db.prepare("UPDATE users SET role = ? WHERE id = ? AND workspace_id = ?").run(nextRole, userId, workspaceId);
    if (Number(res.changes ?? 0) === 0) return null;
    const row = this.db.prepare("SELECT id, email, name, role, workspace_id, created_at FROM users WHERE id = ?").get(userId);
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role),
      workspaceId: String(row.workspace_id),
      createdAt: String(row.created_at)
    };
  }
  createInvitation(input) {
    const inviteToken = crypto.randomBytes(24).toString("hex");
    const tokenHash = sha256(inviteToken);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const expires = new Date(Date.now() + (input.ttlHours ?? 72) * 60 * 60 * 1e3).toISOString();
    const email = input.email.trim().toLowerCase();
    this.db.prepare(
      `INSERT INTO invitations (token_hash, workspace_id, email, role, created_by, expires_at, used_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(tokenHash, input.workspaceId, email, input.role, input.createdBy, expires, now);
    return {
      inviteToken,
      record: { tokenHash, workspaceId: input.workspaceId, email, role: input.role, createdBy: input.createdBy, expiresAt: expires, usedAt: null, createdAt: now }
    };
  }
  listInvitations(workspaceId) {
    const rows = this.db.prepare("SELECT workspace_id, email, role, created_by, expires_at, used_at, created_at FROM invitations WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50").all(workspaceId);
    return rows.map((r) => ({
      workspaceId: String(r.workspace_id),
      email: String(r.email),
      role: String(r.role),
      createdBy: String(r.created_by),
      expiresAt: String(r.expires_at),
      usedAt: r.used_at ? String(r.used_at) : null,
      createdAt: String(r.created_at)
    }));
  }
  acceptInvitation(params) {
    const tokenHash = sha256(params.inviteToken.trim());
    const inv = this.db.prepare("SELECT * FROM invitations WHERE token_hash = ?").get(tokenHash);
    if (!inv) {
      throw new Error("\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.");
    }
    if (inv.used_at) {
      throw new Error("\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u0443\u0436\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043E.");
    }
    if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
      throw new Error("\u0421\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0438\u0441\u0442\u0451\u043A.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const claimed = this.db.prepare("UPDATE invitations SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(now, tokenHash);
    if (Number(claimed.changes ?? 0) !== 1) {
      throw new Error("\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u0443\u0436\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043E.");
    }
    return this.createUser({
      email: String(inv.email),
      name: params.name,
      password: params.password,
      role: String(inv.role),
      workspaceId: String(inv.workspace_id)
    });
  }
  getUserBySessionToken(token) {
    if (!token) return null;
    const tokenHash = sha256(token);
    const row = this.db.prepare(
      `SELECT u.id, u.email, u.name, u.role, u.workspace_id, u.created_at, s.expires_at, s.revoked_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
    ).get(tokenHash);
    if (!row || row.revoked_at) return null;
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return null;
    }
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role),
      workspaceId: String(row.workspace_id),
      createdAt: String(row.created_at)
    };
  }
  deleteSession(token) {
    this.db.prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ?").run((/* @__PURE__ */ new Date()).toISOString(), sha256(token));
  }
  revokeUserSessions(userId) {
    const res = this.db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run((/* @__PURE__ */ new Date()).toISOString(), userId);
    return Number(res.changes ?? 0);
  }
  checkPolicy(level, workspaceId = DEFAULT_WORKSPACE_ID) {
    const ws = this.getWorkspace(workspaceId);
    const policy = ws.state.ai.permissions;
    if (level === "sensitive" && policy.sensitive === "auto") {
      return "approval";
    }
    return policy[level] ?? "approval";
  }
};
function mapMemoryRow(r) {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    kind: String(r.kind),
    category: String(r.category),
    title: String(r.title),
    content: String(r.content),
    verification: String(r.verification),
    source: String(r.source),
    moduleId: r.module_id ? String(r.module_id) : null,
    entityId: r.entity_id ? String(r.entity_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  };
}
function mapEventRow(r) {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    idempotencyKey: String(r.idempotency_key),
    type: String(r.type),
    severity: String(r.severity),
    title: String(r.title),
    description: String(r.description),
    moduleId: String(r.module_id),
    entityId: r.entity_id ? String(r.entity_id) : null,
    responsibleEmployeeId: r.responsible_employee_id ? String(r.responsible_employee_id) : null,
    payload: typeof r.payload_json === "string" ? JSON.parse(r.payload_json) : r.payload_json ?? {},
    status: String(r.status),
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    nextRunAt: String(r.next_run_at),
    lastError: r.last_error ? String(r.last_error) : null,
    createdAt: String(r.created_at),
    processedAt: r.processed_at ? String(r.processed_at) : null
  };
}
function mapApprovalRow(r) {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    source: String(r.source),
    trigger: String(r.trigger_text),
    actionType: String(r.action_type),
    permissionLevel: String(r.permission_level),
    title: String(r.title),
    description: String(r.description),
    reasoning: String(r.reasoning),
    moduleId: String(r.module_id),
    targetEntityId: r.target_entity_id ? String(r.target_entity_id) : null,
    payload: JSON.parse(String(r.payload_json)),
    payloadHash: String(r.payload_hash),
    status: String(r.status),
    resultMessage: r.result_message ? String(r.result_message) : null,
    executedOnce: Number(r.executed_once) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    expiresAt: String(r.expires_at),
    decidedBy: r.decided_by ? String(r.decided_by) : null
  };
}
function toFrontendApproval(apr) {
  return {
    id: apr.id,
    createdAt: apr.createdAt,
    updatedAt: apr.updatedAt,
    source: apr.source === "tool" ? "chat" : apr.source,
    trigger: apr.trigger,
    actionType: apr.actionType,
    permissionLevel: apr.permissionLevel,
    title: apr.title,
    description: apr.description,
    reasoning: apr.reasoning,
    moduleId: apr.moduleId,
    targetEntityId: apr.targetEntityId ?? void 0,
    payload: apr.payload,
    status: apr.status === "expired" ? "expired" : apr.status === "completed" ? "completed" : apr.status === "executing" ? "executing" : apr.status === "requires_manual_recovery" ? "requires_manual_recovery" : apr.status,
    resultMessage: apr.resultMessage ?? void 0,
    payloadHash: apr.payloadHash,
    expiresAt: apr.expiresAt,
    decidedBy: apr.decidedBy ?? void 0
  };
}

// server/auth.ts
import crypto2 from "node:crypto";
var ROLE_CAPABILITIES = {
  owner: /* @__PURE__ */ new Set([
    "read_data",
    "write_records",
    "import_reset",
    "manage_memory",
    "manage_automations",
    "approve_actions",
    "execute_sensitive",
    "view_audit",
    "manage_users",
    "manage_integrations",
    "run_ai_chat",
    "manage_channels"
  ]),
  admin: /* @__PURE__ */ new Set([
    "read_data",
    "write_records",
    "import_reset",
    "manage_memory",
    "manage_automations",
    "approve_actions",
    "execute_sensitive",
    "view_audit",
    "manage_users",
    "manage_integrations",
    "run_ai_chat",
    "manage_channels"
  ]),
  manager: /* @__PURE__ */ new Set([
    "read_data",
    "write_records",
    "manage_memory",
    "manage_automations",
    "approve_actions",
    "view_audit",
    "run_ai_chat"
  ]),
  employee: /* @__PURE__ */ new Set([
    "read_data",
    "write_records",
    "run_ai_chat"
  ])
};
function hasCapability(role, capability) {
  return ROLE_CAPABILITIES[role]?.has(capability) ?? false;
}
function constantTimeEqual(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto2.timingSafeEqual(bufA, bufB);
}
function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length >= 16 && token.length <= 256 ? token : null;
}
function requireAuth(db) {
  return (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: "\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u044F. \u0412\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u0435 \u0432\u0445\u043E\u0434 \u0432 \u0441\u0438\u0441\u0442\u0435\u043C\u0443.",
        code: "AUTH_REQUIRED"
      });
      return;
    }
    Promise.resolve(db.getUserBySessionToken(token)).then((user) => {
      if (!user) {
        res.status(401).json({
          error: "\u0421\u0435\u0441\u0441\u0438\u044F \u043D\u0435\u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0442\u0435\u043B\u044C\u043D\u0430 \u0438\u043B\u0438 \u0438\u0441\u0442\u0435\u043A\u043B\u0430. \u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u0441\u043D\u043E\u0432\u0430.",
          code: "SESSION_INVALID"
        });
        return;
      }
      req.authUser = user;
      req.authToken = token;
      next();
    }).catch(next);
  };
}
function requireCapability(capability) {
  return (req, res, next) => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: "\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u044F.", code: "AUTH_REQUIRED" });
      return;
    }
    if (!hasCapability(user.role, capability)) {
      res.status(403).json({
        error: `\u041D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u043F\u0440\u0430\u0432 \u0434\u043B\u044F \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0438 (${capability}). \u0412\u0430\u0448\u0430 \u0440\u043E\u043B\u044C: ${user.role}.`,
        code: "FORBIDDEN",
        requiredCapability: capability
      });
      return;
    }
    next();
  };
}
function getVerifiedUser(req) {
  if (!req.authUser) {
    throw new Error("Unauthorized access to getVerifiedUser without requireAuth middleware.");
  }
  return req.authUser;
}
function verifyOwnerSetupToken(providedToken) {
  const configured = process.env.OWNER_SETUP_TOKEN?.trim();
  const isProd = process.env.NODE_ENV === "production";
  if (!configured) {
    if (isProd) {
      return {
        allowed: false,
        code: "SETUP_TOKEN_REQUIRED_IN_PROD",
        reason: "\u0412 production-\u0440\u0435\u0436\u0438\u043C\u0435 (NODE_ENV=production) \u043F\u0435\u0440\u0435\u043C\u0435\u043D\u043D\u0430\u044F OWNER_SETUP_TOKEN \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u0430 \u0434\u043B\u044F \u043F\u0435\u0440\u0432\u043E\u043D\u0430\u0447\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430."
      };
    }
    return { allowed: true };
  }
  if (!providedToken || !constantTimeEqual(providedToken.trim(), configured)) {
    return {
      allowed: false,
      code: "SETUP_TOKEN_INVALID",
      reason: "\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 OWNER_SETUP_TOKEN \u0434\u043B\u044F \u043F\u0435\u0440\u0432\u043E\u043D\u0430\u0447\u0430\u043B\u044C\u043D\u043E\u0439 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430."
    };
  }
  return { allowed: true };
}
function rejectIdentitySpoofing(req, res, next) {
  const user = req.authUser;
  if (!user) {
    next();
    return;
  }
  const spoofHeaders = ["x-actor-id", "x-user-role", "x-role", "x-workspace-id", "x-permission-level", "x-bypass-approval"];
  for (const h of spoofHeaders) {
    const val = req.headers[h];
    if (typeof val === "string" && val.trim() !== "") {
      res.status(403).json({
        error: `\u041F\u0435\u0440\u0435\u0434\u0430\u0447\u0430 \u0441\u043B\u0443\u0436\u0435\u0431\u043D\u043E\u0433\u043E \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043A\u0430 ${h} \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u0430: \u043B\u0438\u0447\u043D\u043E\u0441\u0442\u044C \u0438 \u0440\u043E\u043B\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u044F\u044E\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u043E\u0439 \u0441\u0435\u0441\u0441\u0438\u0435\u0439.`,
        code: "IDENTITY_SPOOFING_BLOCKED"
      });
      return;
    }
  }
  const q = req.query;
  for (const key of ["actorId", "actorRole", "role", "workspaceId", "bypassApproval"]) {
    if (typeof q?.[key] === "string" && q[key].trim() !== "") {
      res.status(403).json({
        error: `\u041F\u043E\u0434\u043C\u0435\u043D\u0430 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u0430 ${key} \u0447\u0435\u0440\u0435\u0437 query-\u0441\u0442\u0440\u043E\u043A\u0443 \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u0430.`,
        code: "IDENTITY_SPOOFING_BLOCKED"
      });
      return;
    }
  }
  const body = req.body && typeof req.body === "object" ? req.body : null;
  if (body) {
    if (typeof body.workspaceId === "string" && body.workspaceId.trim() && body.workspaceId.trim() !== user.workspaceId) {
      res.status(403).json({
        error: "\u041F\u043E\u043F\u044B\u0442\u043A\u0430 \u043F\u043E\u0434\u043C\u0435\u043D\u044B workspaceId \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430.",
        code: "WORKSPACE_SPOOFING_BLOCKED"
      });
      return;
    }
    if (typeof body.actorId === "string" || typeof body.actorRole === "string" || body.bypassApproval !== void 0) {
      res.status(403).json({
        error: "\u041F\u0435\u0440\u0435\u0434\u0430\u0447\u0430 actorId / actorRole / bypassApproval \u043E\u0442 \u043A\u043B\u0438\u0435\u043D\u0442\u0430 \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u0430.",
        code: "IDENTITY_SPOOFING_BLOCKED"
      });
      return;
    }
  }
  next();
}
function createLoginRateLimiter(maxAttempts = 8, windowMs = 15 * 6e4) {
  const buckets = /* @__PURE__ */ new Map();
  return {
    check(key) {
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry || entry.resetAt <= now) {
        return { allowed: true };
      }
      if (entry.count >= maxAttempts) {
        return {
          allowed: false,
          retryAfterSec: Math.ceil((entry.resetAt - now) / 1e3)
        };
      }
      return { allowed: true };
    },
    recordFailure(key) {
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry || entry.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        entry.count += 1;
      }
    },
    reset(key) {
      buckets.delete(key);
    }
  };
}

// server/channels.ts
import crypto3 from "node:crypto";
import nodemailer from "nodemailer";
function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const from = process.env.SMTP_FROM?.trim() || user || "";
  if (!host || !user || !pass) return null;
  return { host, port, secure, user, pass, from };
}
function getWhatsAppConfig() {
  const token = process.env.WHATSAPP_API_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || process.env.WHATSAPP_ACCESS_TOKEN?.trim() || "";
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "";
  if (!token || !phoneId) return null;
  return { token, phoneId };
}
var cachedSmtpHealth = null;
var cachedTelegramHealth = null;
var cachedWhatsAppHealth = null;
function getChannelStatuses() {
  const smtp = getSmtpConfig();
  const tgOk = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  const wa = getWhatsAppConfig();
  const crmOk = Boolean(process.env.CRM_WEBHOOK_SECRET?.trim());
  const emailState = !smtp ? "disconnected" : cachedSmtpHealth && Date.now() - cachedSmtpHealth.checkedAt < 10 * 6e4 ? cachedSmtpHealth.state : "configured";
  const tgState = !tgOk ? "disconnected" : cachedTelegramHealth && Date.now() - cachedTelegramHealth.checkedAt < 10 * 6e4 ? cachedTelegramHealth.state : "configured";
  const waState = !wa ? "disconnected" : cachedWhatsAppHealth && Date.now() - cachedWhatsAppHealth.checkedAt < 10 * 6e4 ? cachedWhatsAppHealth.state : "configured";
  return [
    {
      id: "email",
      name: "Email (SMTP)",
      configured: Boolean(smtp),
      state: emailState,
      details: !smtp ? "\u041D\u0435 \u0437\u0430\u0434\u0430\u043D\u044B SMTP_HOST / SMTP_USER / SMTP_PASS" : emailState === "connected" ? `SMTP \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D \u0438 \u043F\u0440\u043E\u0432\u0435\u0440\u0435\u043D (${smtp.host}:${smtp.port})` : emailState === "error" ? `\u041E\u0448\u0438\u0431\u043A\u0430 SMTP: ${cachedSmtpHealth?.error || "\u043F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0443\u0447\u0451\u0442\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435"}` : `SMTP \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D (${smtp.host}:${smtp.port}), \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u043B\u0430\u0441\u044C`,
      lastError: emailState === "error" ? cachedSmtpHealth?.error : void 0
    },
    {
      id: "telegram",
      name: "Telegram Bot API",
      configured: tgOk,
      state: tgState,
      details: !tgOk ? "\u041D\u0435 \u0437\u0430\u0434\u0430\u043D TELEGRAM_BOT_TOKEN" : tgState === "connected" && cachedTelegramHealth?.detail ? cachedTelegramHealth.detail : tgState === "error" ? `\u041E\u0448\u0438\u0431\u043A\u0430 Telegram API: ${cachedTelegramHealth?.error || "\u043F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0442\u043E\u043A\u0435\u043D"}` : process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ? "\u0422\u043E\u043A\u0435\u043D \u0431\u043E\u0442\u0430 \u0438 \u0441\u0435\u043A\u0440\u0435\u0442 webhook \u0437\u0430\u0434\u0430\u043D\u044B (\u0436\u0438\u0432\u043E\u0439 getMe \u0435\u0449\u0451 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D)" : "\u0422\u043E\u043A\u0435\u043D \u0431\u043E\u0442\u0430 \u0437\u0430\u0434\u0430\u043D (TELEGRAM_WEBHOOK_SECRET \u043D\u0435 \u0437\u0430\u0434\u0430\u043D \u2014 \u0432\u0445\u043E\u0434\u044F\u0449\u0438\u0439 webhook \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D)",
      lastError: tgState === "error" ? cachedTelegramHealth?.error : void 0
    },
    {
      id: "whatsapp",
      name: "WhatsApp Business Cloud API",
      configured: Boolean(wa),
      state: waState,
      details: !wa ? "\u041D\u0435 \u0437\u0430\u0434\u0430\u043D\u044B WHATSAPP_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID" : waState === "connected" && cachedWhatsAppHealth?.detail ? cachedWhatsAppHealth.detail : waState === "error" ? `\u041E\u0448\u0438\u0431\u043A\u0430 WhatsApp Cloud API: ${cachedWhatsAppHealth?.error || "\u043F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0442\u043E\u043A\u0435\u043D \u0438 Phone ID"}` : process.env.WHATSAPP_APP_SECRET?.trim() ? "\u0422\u043E\u043A\u0435\u043D, Phone ID \u0438 App Secret \u0437\u0430\u0434\u0430\u043D\u044B (\u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 Graph API \u0435\u0449\u0451 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0430)" : "\u0422\u043E\u043A\u0435\u043D \u0438 Phone ID \u0437\u0430\u0434\u0430\u043D\u044B (WHATSAPP_APP_SECRET \u043D\u0435 \u0437\u0430\u0434\u0430\u043D \u2014 \u0432\u0445\u043E\u0434\u044F\u0449\u0438\u0439 webhook \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D)",
      lastError: waState === "error" ? cachedWhatsAppHealth?.error : void 0
    },
    {
      id: "crm_webhook",
      name: "\u0412\u0445\u043E\u0434\u044F\u0449\u0438\u0435 \u0432\u0435\u0431\u0445\u0443\u043A\u0438 CRM",
      configured: crmOk,
      state: crmOk ? "configured" : "disconnected",
      details: crmOk ? "\u0421\u0435\u043A\u0440\u0435\u0442 \u043F\u043E\u0434\u043F\u0438\u0441\u0438 \u0437\u0430\u0434\u0430\u043D (raw-body HMAC-SHA256)" : "\u041D\u0435 \u0437\u0430\u0434\u0430\u043D CRM_WEBHOOK_SECRET"
    }
  ];
}
function verifyWebhookSignatureRaw(channel, rawBody, signatureHeader) {
  const secret = channel === "crm_webhook" ? process.env.CRM_WEBHOOK_SECRET?.trim() : channel === "whatsapp" ? process.env.WHATSAPP_APP_SECRET?.trim() : channel === "telegram" ? process.env.TELEGRAM_WEBHOOK_SECRET?.trim() : void 0;
  if (!secret) {
    return { valid: false, reason: `\u0421\u0435\u043A\u0440\u0435\u0442 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 \u043F\u043E\u0434\u043F\u0438\u0441\u0438 \u0434\u043B\u044F \u043A\u0430\u043D\u0430\u043B\u0430 ${channel} \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435.` };
  }
  if (!signatureHeader || !signatureHeader.trim()) {
    return { valid: false, reason: "\u041E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u043F\u043E\u0434\u043F\u0438\u0441\u0438 webhook." };
  }
  if (channel === "telegram") {
    const a2 = Buffer.from(signatureHeader.trim(), "utf8");
    const b2 = Buffer.from(secret, "utf8");
    if (a2.length !== b2.length || !crypto3.timingSafeEqual(a2, b2)) {
      return { valid: false, reason: "\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0442\u043E\u043A\u0435\u043D Telegram webhook." };
    }
    return { valid: true };
  }
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    return { valid: false, reason: "\u041F\u0443\u0441\u0442\u043E\u0435 raw-\u0442\u0435\u043B\u043E \u0437\u0430\u043F\u0440\u043E\u0441\u0430 \u2014 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 HMAC \u043D\u0435\u0432\u043E\u0437\u043C\u043E\u0436\u043D\u0430." };
  }
  const expectedHex = crypto3.createHmac("sha256", secret).update(rawBody).digest("hex");
  const provided = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) {
    return { valid: false, reason: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 HMAC-SHA256 \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043A\u0430." };
  }
  const a = Buffer.from(provided, "hex");
  const b = Buffer.from(expectedHex, "hex");
  if (a.length !== b.length || !crypto3.timingSafeEqual(a, b)) {
    return { valid: false, reason: "HMAC-\u043F\u043E\u0434\u043F\u0438\u0441\u044C webhook \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u043B\u0430 \u0441 raw-\u0431\u0430\u0439\u0442\u0430\u043C\u0438 \u0442\u0435\u043B\u0430 \u0437\u0430\u043F\u0440\u043E\u0441\u0430." };
  }
  return { valid: true };
}
function parseTelegramUpdate(body) {
  const msg = body.message || body.edited_message || body.channel_post;
  if (!msg) return null;
  const chat = msg.chat;
  const from = msg.from;
  const chatId = chat?.id !== void 0 ? String(chat.id) : "";
  const msgId = msg.message_id !== void 0 ? String(msg.message_id) : "";
  const text = typeof msg.text === "string" ? msg.text.trim() : typeof msg.caption === "string" ? msg.caption.trim() : "";
  if (!chatId || !msgId) return null;
  const senderName = [from?.first_name, from?.last_name].filter((v) => typeof v === "string" && v.trim()).join(" ").trim() || (typeof from?.username === "string" ? `@${from.username}` : void 0);
  return {
    channel: "telegram",
    externalMessageId: `tg:${chatId}:${msgId}`,
    senderExternalId: chatId,
    senderName,
    text: text.slice(0, 2e3) || "(\u0432\u043B\u043E\u0436\u0435\u043D\u0438\u0435 \u0431\u0435\u0437 \u0442\u0435\u043A\u0441\u0442\u0430)",
    rawType: typeof msg.text === "string" ? "text" : "media"
  };
}
function parseWhatsAppWebhook(body) {
  const messages = [];
  const statuses = [];
  const entries = Array.isArray(body.entry) ? body.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change.value;
      if (!value) continue;
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const contactNames = /* @__PURE__ */ new Map();
      for (const c of contacts) {
        const waId = typeof c.wa_id === "string" ? c.wa_id : "";
        const profileName = c.profile?.name;
        if (waId && typeof profileName === "string") {
          contactNames.set(waId, profileName);
        }
      }
      if (Array.isArray(value.messages)) {
        for (const rawMsg of value.messages) {
          const msgId = typeof rawMsg.id === "string" ? rawMsg.id : "";
          const from = typeof rawMsg.from === "string" ? rawMsg.from : "";
          const type = typeof rawMsg.type === "string" ? rawMsg.type : "text";
          const textBody = rawMsg.text?.body;
          const buttonText = rawMsg.button?.text;
          const text = typeof textBody === "string" ? textBody.trim() : typeof buttonText === "string" ? buttonText.trim() : `[${type}]`;
          if (!msgId || !from) continue;
          messages.push({
            channel: "whatsapp",
            externalMessageId: msgId,
            senderExternalId: from,
            senderName: contactNames.get(from),
            text: text.slice(0, 2e3),
            rawType: type
          });
        }
      }
      if (Array.isArray(value.statuses)) {
        for (const rawSt of value.statuses) {
          const extId = typeof rawSt.id === "string" ? rawSt.id : "";
          const st = typeof rawSt.status === "string" ? rawSt.status : "";
          if (!extId || !["sent", "delivered", "read", "failed"].includes(st)) continue;
          const errors = Array.isArray(rawSt.errors) ? rawSt.errors : [];
          const errMsg = errors[0]?.title || errors[0]?.message;
          statuses.push({
            channel: "whatsapp",
            externalMessageId: extId,
            status: st,
            error: typeof errMsg === "string" ? errMsg : void 0
          });
        }
      }
    }
  }
  return { messages, statuses };
}
function parseCrmWebhook(body) {
  const externalMessageId = typeof body.externalMessageId === "string" && body.externalMessageId.trim() || typeof body.eventId === "string" && body.eventId.trim() || typeof body.id === "string" && body.id.trim() || "";
  const text = typeof body.text === "string" && body.text.trim() || typeof body.message === "string" && body.message.trim() || typeof body.summary === "string" && body.summary.trim() || "";
  if (!text) return null;
  const senderExternalId = typeof body.senderId === "string" && body.senderId.trim() || typeof body.contactEmail === "string" && body.contactEmail.trim() || typeof body.clientId === "string" && body.clientId.trim() || "crm-external";
  return {
    channel: "crm_webhook",
    externalMessageId: externalMessageId || `crm:${crypto3.createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 24)}`,
    senderExternalId,
    senderName: typeof body.senderName === "string" ? body.senderName.trim() : void 0,
    text: text.slice(0, 2e3),
    clientId: typeof body.clientId === "string" && body.clientId.trim() ? body.clientId.trim() : void 0
  };
}
async function verifySmtpConnection() {
  const smtp = getSmtpConfig();
  if (!smtp) {
    cachedSmtpHealth = { state: "disconnected", checkedAt: Date.now() };
    return { ok: false, state: "disconnected", detail: "SMTP \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D (SMTP_HOST / SMTP_USER / SMTP_PASS)." };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 1e4
    });
    await transporter.verify();
    cachedSmtpHealth = { state: "connected", checkedAt: Date.now() };
    return { ok: true, state: "connected", detail: `SMTP-\u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u043E (${smtp.host}:${smtp.port}).` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438 SMTP.";
    cachedSmtpHealth = { state: "error", checkedAt: Date.now(), error: msg };
    return { ok: false, state: "error", detail: msg };
  }
}
async function verifyTelegramConnection(fetchFn = fetch) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    cachedTelegramHealth = { state: "disconnected", checkedAt: Date.now() };
    return { ok: false, state: "disconnected", detail: "Telegram Bot API \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D (TELEGRAM_BOT_TOKEN)." };
  }
  try {
    const res = await fetchFn(`https://api.telegram.org/bot${token}/getMe`, {
      signal: AbortSignal.timeout(8e3)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      const msg = json.description || `Telegram HTTP ${res.status}`;
      cachedTelegramHealth = { state: "error", checkedAt: Date.now(), error: msg };
      return { ok: false, state: "error", detail: msg };
    }
    const detail = `Telegram Bot API \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D (@${json.result?.username || "bot"}).`;
    cachedTelegramHealth = { state: "connected", checkedAt: Date.now(), detail };
    return { ok: true, state: "connected", detail };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "\u0421\u0431\u043E\u0439 \u0441\u0435\u0442\u0438 \u043F\u0440\u0438 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0435 Telegram API.";
    cachedTelegramHealth = { state: "error", checkedAt: Date.now(), error: msg };
    return { ok: false, state: "error", detail: msg };
  }
}
async function verifyWhatsAppConnection(fetchFn = fetch) {
  const wa = getWhatsAppConfig();
  if (!wa) {
    cachedWhatsAppHealth = { state: "disconnected", checkedAt: Date.now() };
    return {
      ok: false,
      state: "disconnected",
      detail: "WhatsApp Cloud API \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D (WHATSAPP_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID)."
    };
  }
  try {
    const res = await fetchFn(
      `https://graph.facebook.com/v20.0/${wa.phoneId}?fields=id,display_phone_number`,
      {
        headers: { Authorization: `Bearer ${wa.token}` },
        signal: AbortSignal.timeout(8e3)
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = json.error?.message || `WhatsApp Graph API HTTP ${res.status}`;
      cachedWhatsAppHealth = { state: "error", checkedAt: Date.now(), error: msg };
      return { ok: false, state: "error", detail: msg };
    }
    const detail = `WhatsApp Cloud API \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D (${json.display_phone_number || json.id || wa.phoneId}).`;
    cachedWhatsAppHealth = { state: "connected", checkedAt: Date.now(), detail };
    return { ok: true, state: "connected", detail };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "\u0421\u0431\u043E\u0439 \u0441\u0435\u0442\u0438 \u043F\u0440\u0438 \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0435 WhatsApp API.";
    cachedWhatsAppHealth = { state: "error", checkedAt: Date.now(), error: msg };
    return { ok: false, state: "error", detail: msg };
  }
}
async function verifyChannelConnections(channel, fetchFn = fetch) {
  const results = {};
  if (!channel || channel === "email") {
    results.email = await verifySmtpConnection();
  }
  if (!channel || channel === "telegram") {
    results.telegram = await verifyTelegramConnection(fetchFn);
  }
  if (!channel || channel === "whatsapp") {
    results.whatsapp = await verifyWhatsAppConnection(fetchFn);
  }
  if (!channel || channel === "crm_webhook") {
    const crmOk = Boolean(process.env.CRM_WEBHOOK_SECRET?.trim());
    results.crm_webhook = {
      ok: crmOk,
      state: crmOk ? "configured" : "disconnected",
      detail: crmOk ? "\u0421\u0435\u043A\u0440\u0435\u0442 CRM_WEBHOOK_SECRET \u0437\u0430\u0434\u0430\u043D (\u0432\u0445\u043E\u0434\u044F\u0449\u0438\u0439 HMAC-SHA256 \u0430\u043A\u0442\u0438\u0432\u0435\u043D)." : "CRM_WEBHOOK_SECRET \u043D\u0435 \u0437\u0430\u0434\u0430\u043D."
    };
  }
  return {
    checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
    results,
    channels: getChannelStatuses()
  };
}
async function sendEmailSmtp(params) {
  const smtp = getSmtpConfig();
  if (!smtp) {
    return {
      delivered: false,
      providerConfigured: false,
      deliveryStatus: "local_only",
      note: "SMTP \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 \u2014 \u043F\u0438\u0441\u044C\u043C\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u0442\u043E\u043B\u044C\u043A\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u0432 CRM."
    };
  }
  if (!params.recipient || !params.recipient.includes("@")) {
    return {
      delivered: false,
      providerConfigured: true,
      deliveryStatus: "failed",
      error: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 email \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F.",
      note: "\u041E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 email \u043E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u0430: \u0443\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0430\u0434\u0440\u0435\u0441 \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F."
    };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 1e4
    });
    const info = await transporter.sendMail({
      from: smtp.from,
      to: params.recipient,
      subject: params.subject?.trim() || "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438",
      text: params.text
    });
    cachedSmtpHealth = { state: "connected", checkedAt: Date.now() };
    return {
      delivered: true,
      providerConfigured: true,
      deliveryStatus: "sent",
      externalMessageId: info.messageId,
      note: `\u041F\u0438\u0441\u044C\u043C\u043E \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043E SMTP-\u0441\u0435\u0440\u0432\u0435\u0440\u0443 (${info.messageId}).`
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 SMTP-\u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438.";
    cachedSmtpHealth = { state: "error", checkedAt: Date.now(), error: msg };
    return {
      delivered: false,
      providerConfigured: true,
      deliveryStatus: "failed",
      error: msg,
      note: "SMTP-\u043F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 \u0432\u0435\u0440\u043D\u0443\u043B \u043E\u0448\u0438\u0431\u043A\u0443 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438."
    };
  }
}
async function sendExternalMessage(params, fetchFn = fetch) {
  if (params.channel === "email") {
    return sendEmailSmtp(params);
  }
  if (params.channel === "telegram") {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      return {
        delivered: false,
        providerConfigured: false,
        deliveryStatus: "local_only",
        note: "\u041A\u0430\u043D\u0430\u043B Telegram Bot API \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D \u2014 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u043B\u0430\u0441\u044C."
      };
    }
    try {
      const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: params.recipient, text: params.text }),
        signal: AbortSignal.timeout(8e3)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        return {
          delivered: false,
          providerConfigured: true,
          deliveryStatus: "failed",
          error: json.description || `Telegram HTTP ${res.status}`,
          note: "\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 Telegram \u0432\u0435\u0440\u043D\u0443\u043B \u043E\u0448\u0438\u0431\u043A\u0443 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438."
        };
      }
      return {
        delivered: true,
        providerConfigured: true,
        deliveryStatus: "sent",
        externalMessageId: String(json.result?.message_id ?? ""),
        note: "\u0414\u043E\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043E \u0447\u0435\u0440\u0435\u0437 Telegram Bot API."
      };
    } catch (err) {
      return {
        delivered: false,
        providerConfigured: true,
        deliveryStatus: "failed",
        error: err instanceof Error ? err.message : "\u0421\u0431\u043E\u0439 \u0441\u0435\u0442\u0438 \u043F\u0440\u0438 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0438 \u043A Telegram API.",
        note: "\u0414\u043E\u0441\u0442\u0430\u0432\u043A\u0430 \u0432 Telegram \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u043B\u0430\u0441\u044C \u043E\u0448\u0438\u0431\u043A\u043E\u0439."
      };
    }
  }
  if (params.channel === "whatsapp") {
    const wa = getWhatsAppConfig();
    if (!wa) {
      return {
        delivered: false,
        providerConfigured: false,
        deliveryStatus: "local_only",
        note: "\u041A\u0430\u043D\u0430\u043B WhatsApp Business Cloud API \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D \u2014 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u043B\u0430\u0441\u044C."
      };
    }
    try {
      const res = await fetchFn(`https://graph.facebook.com/v20.0/${wa.phoneId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${wa.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: params.recipient,
          type: "text",
          text: { body: params.text }
        }),
        signal: AbortSignal.timeout(8e3)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          delivered: false,
          providerConfigured: true,
          deliveryStatus: "failed",
          error: json.error?.message || `WhatsApp HTTP ${res.status}`,
          note: "\u041F\u0440\u043E\u0432\u0430\u0439\u0434\u0435\u0440 WhatsApp \u0432\u0435\u0440\u043D\u0443\u043B \u043E\u0448\u0438\u0431\u043A\u0443 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438."
        };
      }
      return {
        delivered: true,
        providerConfigured: true,
        deliveryStatus: "sent",
        externalMessageId: json.messages?.[0]?.id,
        note: "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E \u0447\u0435\u0440\u0435\u0437 WhatsApp Business Cloud API (\u043E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F callback \u0441\u0442\u0430\u0442\u0443\u0441\u0430 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438)."
      };
    } catch (err) {
      return {
        delivered: false,
        providerConfigured: true,
        deliveryStatus: "failed",
        error: err instanceof Error ? err.message : "\u0421\u0431\u043E\u0439 \u0441\u0435\u0442\u0438 \u043F\u0440\u0438 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0438 \u043A WhatsApp API.",
        note: "\u0414\u043E\u0441\u0442\u0430\u0432\u043A\u0430 \u0432 WhatsApp \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u043B\u0430\u0441\u044C \u043E\u0448\u0438\u0431\u043A\u043E\u0439."
      };
    }
  }
  return {
    delivered: false,
    providerConfigured: false,
    deliveryStatus: "local_only",
    note: `\u041A\u0430\u043D\u0430\u043B ${params.channel} \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u043D\u0430 \u043F\u0440\u0438\u0451\u043C \u2014 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u0432 CRM.`
  };
}

// server/agentTools.ts
var VALID_DEAL_STAGES = ["lead", "qualification", "proposal", "negotiation", "won", "lost"];
var VALID_ORDER_STATUSES = ["new", "confirmed", "in_production", "ready", "shipped", "cancelled"];
var VALID_TASK_STATUSES = ["todo", "in_progress", "review", "done"];
var VALID_TASK_PRIORITIES = ["low", "medium", "high"];
function str(val, max = 500) {
  return typeof val === "string" ? val.trim().slice(0, max) : "";
}
function classifyTextDeterministic(text) {
  const lower = text.toLowerCase();
  if (/жалоб|брак|претенз|суд|юрист|возврат|вернит|некачеств/.test(lower)) {
    return {
      intent: "\u0416\u0430\u043B\u043E\u0431\u0430 / \u043F\u0440\u0435\u0442\u0435\u043D\u0437\u0438\u044F",
      urgency: "high",
      sentiment: "negative",
      shouldEscalate: true,
      escalationReason: "\u041E\u0431\u043D\u0430\u0440\u0443\u0436\u0435\u043D\u044B \u043F\u0440\u0438\u0437\u043D\u0430\u043A\u0438 \u043F\u0440\u0435\u0442\u0435\u043D\u0437\u0438\u0438, \u0441\u043F\u043E\u0440\u0430 \u0438\u043B\u0438 \u0432\u043E\u0437\u0432\u0440\u0430\u0442\u0430 \u2014 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0443\u0447\u0430\u0441\u0442\u0438\u0435 \u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0438\u0442\u0435\u043B\u044F."
    };
  }
  if (/срочно|горит|просроч|когда.*отгруз|задерж|авари/.test(lower)) {
    return {
      intent: "\u0421\u0440\u043E\u0447\u043D\u044B\u0439 \u0432\u043E\u043F\u0440\u043E\u0441 \u043F\u043E \u0441\u0440\u043E\u043A\u0430\u043C",
      urgency: "high",
      sentiment: "urgent",
      shouldEscalate: true,
      escalationReason: "\u041A\u043B\u0438\u0435\u043D\u0442 \u0441\u0438\u0433\u043D\u0430\u043B\u0438\u0437\u0438\u0440\u0443\u0435\u0442 \u043E \u043A\u0440\u0438\u0442\u0438\u0447\u043D\u043E\u0441\u0442\u0438 \u0441\u0440\u043E\u043A\u043E\u0432 \u0438\u043B\u0438 \u0437\u0430\u0434\u0435\u0440\u0436\u043A\u0435."
    };
  }
  if (/счёт|счет|аванс|оплат|рассроч|скидк|цен|стоимост/.test(lower)) {
    return {
      intent: "\u041A\u043E\u043C\u043C\u0435\u0440\u0447\u0435\u0441\u043A\u0438\u0439 / \u0444\u0438\u043D\u0430\u043D\u0441\u043E\u0432\u044B\u0439 \u0432\u043E\u043F\u0440\u043E\u0441",
      urgency: "medium",
      sentiment: "neutral",
      shouldEscalate: /скидк|рассроч|разбит/.test(lower),
      escalationReason: /скидк|рассроч|разбит/.test(lower) ? "\u0417\u0430\u043F\u0440\u043E\u0448\u0435\u043D\u044B \u043D\u0435\u0441\u0442\u0430\u043D\u0434\u0430\u0440\u0442\u043D\u044B\u0435 \u0444\u0438\u043D\u0430\u043D\u0441\u043E\u0432\u044B\u0435 \u0443\u0441\u043B\u043E\u0432\u0438\u044F \u2014 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0441\u043E\u0433\u043B\u0430\u0441\u043E\u0432\u0430\u043D\u0438\u0435." : ""
    };
  }
  if (/статус|этап|готовност|где.*заказ/.test(lower)) {
    return {
      intent: "\u0417\u0430\u043F\u0440\u043E\u0441 \u0441\u0442\u0430\u0442\u0443\u0441\u0430 \u0437\u0430\u043A\u0430\u0437\u0430",
      urgency: "medium",
      sentiment: "neutral",
      shouldEscalate: false,
      escalationReason: ""
    };
  }
  return {
    intent: "\u041E\u0431\u0449\u0435\u0435 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u0435",
    urgency: "low",
    sentiment: "neutral",
    shouldEscalate: false,
    escalationReason: ""
  };
}
var AgentToolRegistry = class {
  constructor() {
    this.tools = /* @__PURE__ */ new Map();
    this.registerDefaults();
  }
  register(def) {
    this.tools.set(def.name, def);
  }
  list() {
    return Array.from(this.tools.values()).map(({ name, category, description, permissionLevel, parameters }) => ({
      name,
      category,
      description,
      permissionLevel,
      parameters
    }));
  }
  getGeminiFunctionDeclarations() {
    return Array.from(this.tools.values()).map((t) => ({
      type: "function",
      name: t.name,
      description: t.description,
      parameters: t.parameters
    }));
  }
  async execute(params) {
    const wsId = params.workspaceId?.trim() || DEFAULT_WORKSPACE_ID;
    const tool = this.tools.get(params.name);
    if (!tool) {
      return {
        ok: false,
        status: "error",
        result: { error: `\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 \xAB${params.name}\xBB \u043D\u0435 \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u043D \u0432 AgentToolRegistry.` }
      };
    }
    const scopedIdemKey = params.idempotencyKey ? `${wsId}:${params.idempotencyKey}` : void 0;
    if (scopedIdemKey) {
      const cached = await params.db.getIdempotencyResult(scopedIdemKey, wsId);
      if (cached) {
        return {
          ok: Boolean(cached.ok ?? true),
          status: cached.status ?? "executed",
          result: { ...cached.result ?? {}, deduplicated: true }
        };
      }
    }
    const requiredCap = tool.requiredCapability ?? (tool.permissionLevel === "read" || tool.permissionLevel === "analyze" ? "read_data" : tool.category === "automation" ? "manage_automations" : tool.permissionLevel === "sensitive" ? "execute_sensitive" : "write_records");
    if (params.actor.role && !hasCapability(params.actor.role, requiredCap)) {
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId: str(params.args.targetEntityId || params.args.id || params.args.orderId || params.args.dealId) || null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: "denied_rbac",
        approvalId: null,
        payloadHash: canonicalHash({ tool: tool.name, args: params.args }),
        status: "denied",
        resultSummary: `\u041D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u043F\u0440\u0430\u0432 \u0440\u043E\u043B\u0438 ${params.actor.role} \u0434\u043B\u044F ${tool.name} (${requiredCap}).`,
        errorMessage: null
      });
      return {
        ok: false,
        status: "denied",
        result: { error: `\u041D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u043F\u0440\u0430\u0432 \u0440\u043E\u043B\u0438 ${params.actor.role} \u0434\u043B\u044F \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F ${tool.name} (\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F ${requiredCap}).` }
      };
    }
    for (const reqKey of tool.parameters.required ?? []) {
      const v = params.args?.[reqKey];
      if (v === void 0 || v === null || typeof v === "string" && !v.trim()) {
        return {
          ok: false,
          status: "error",
          result: { error: `\u041E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440 \xAB${reqKey}\xBB \u0434\u043B\u044F \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u0430 ${tool.name}.` }
        };
      }
    }
    const isWriteTool = tool.category !== "read";
    const decision = await params.db.checkPolicy(tool.permissionLevel, wsId);
    const pHash = canonicalHash({ tool: tool.name, args: params.args });
    if (decision === "denied" && params.actor.type === "agent") {
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId: str(params.args.targetEntityId || params.args.id || params.args.orderId || params.args.dealId) || null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: "denied",
        approvalId: null,
        payloadHash: pHash,
        status: "denied",
        resultSummary: `\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435 ${tool.name} \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E \u043F\u043E\u043B\u0438\u0442\u0438\u043A\u043E\u0439 \u043F\u0440\u0430\u0432 (${tool.permissionLevel}: denied).`,
        errorMessage: null
      });
      return {
        ok: false,
        status: "denied",
        result: { error: `\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u0435 ${tool.name} \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E \u043F\u043E\u043B\u0438\u0442\u0438\u043A\u043E\u0439 \u043F\u0440\u0430\u0432 (${tool.permissionLevel}).` }
      };
    }
    if (isWriteTool && decision === "approval" && !params.actor.bypassApproval && tool.name !== "createApprovalRequest") {
      const approval = await params.db.createApproval({
        workspaceId: wsId,
        source: "tool",
        trigger: `tool:${tool.name}`,
        actionType: tool.name,
        permissionLevel: tool.permissionLevel,
        title: str(params.args.title) || `\u0417\u0430\u043F\u0440\u043E\u0441 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F: ${tool.name}`,
        description: tool.description,
        reasoning: str(params.args.reasoning) || `\u041F\u043E\u043B\u0438\u0442\u0438\u043A\u0430 \u043F\u0440\u0430\u0432 (${tool.permissionLevel}) \u0442\u0440\u0435\u0431\u0443\u0435\u0442 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0447\u0435\u043B\u043E\u0432\u0435\u043A\u0430 \u043F\u0435\u0440\u0435\u0434 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435\u043C ${tool.name}.`,
        moduleId: str(params.args.moduleId) || (tool.category === "communication" ? "clients" : tool.category === "automation" ? "tasks" : "sales"),
        targetEntityId: str(params.args.targetEntityId || params.args.dealId || params.args.orderId || params.args.clientId || params.args.taskId) || null,
        payload: { toolName: tool.name, args: params.args }
      });
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: `tool:${tool.name}`,
        targetModule: approval.moduleId,
        targetEntityId: approval.targetEntityId,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: "approval_required",
        approvalId: approval.id,
        payloadHash: approval.payloadHash,
        status: "pending",
        resultSummary: `\u0421\u043E\u0437\u0434\u0430\u043D \u0437\u0430\u043F\u0440\u043E\u0441 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F ${approval.id} \u0434\u043B\u044F ${tool.name}.`,
        errorMessage: null
      });
      const outcome = {
        ok: true,
        status: "approval_required",
        result: {
          message: `\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u0435 ${tool.name} \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043E \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439 (${approval.id}). \u041E\u043D\u043E \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E \u0434\u043E \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0447\u0435\u043B\u043E\u0432\u0435\u043A\u043E\u043C.`,
          approvalId: approval.id,
          permissionLevel: tool.permissionLevel
        },
        approval
      };
      if (scopedIdemKey) {
        await params.db.storeIdempotencyResult(scopedIdemKey, wsId, { ok: true, status: outcome.status, result: outcome.result });
      }
      return outcome;
    }
    try {
      const result = await tool.execute(params.db, params.args, params.actor, wsId);
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: params.actor.approvalId ? `approval:${params.actor.approvalId}` : `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId: str(result.entityId || params.args.targetEntityId || params.args.dealId || params.args.orderId || params.args.clientId || params.args.taskId) || null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: params.actor.bypassApproval ? "approved" : decision,
        approvalId: params.actor.approvalId ?? null,
        payloadHash: pHash,
        status: "ok",
        resultSummary: str(result.summary || result.message) || `\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 ${tool.name} \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D \u0443\u0441\u043F\u0435\u0448\u043D\u043E.`,
        errorMessage: null
      });
      if (scopedIdemKey) {
        await params.db.storeIdempotencyResult(scopedIdemKey, wsId, { ok: true, status: "executed", result });
      }
      return { ok: true, status: "executed", result };
    } catch (err) {
      const message = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u0430.";
      await params.db.appendAudit({
        workspaceId: wsId,
        actorType: params.actor.type,
        actorId: params.actor.id,
        initiatingEvent: params.actor.approvalId ? `approval:${params.actor.approvalId}` : `tool:${tool.name}`,
        targetModule: str(params.args.moduleId) || tool.category,
        targetEntityId: str(params.args.targetEntityId || params.args.id) || null,
        operation: tool.name,
        permissionLevel: tool.permissionLevel,
        permissionDecision: params.actor.bypassApproval ? "approved" : decision,
        approvalId: params.actor.approvalId ?? null,
        payloadHash: pHash,
        status: "failed",
        resultSummary: `\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F ${tool.name}.`,
        errorMessage: message
      });
      return { ok: false, status: "error", result: { error: message } };
    }
  }
  registerDefaults() {
    this.register({
      name: "searchCustomers",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u0438\u0441\u043A \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u0432 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438 \u043F\u043E \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044E, \u043A\u043E\u043D\u0442\u0430\u043A\u0442\u043D\u043E\u043C\u0443 \u043B\u0438\u0446\u0443, \u0433\u043E\u0440\u043E\u0434\u0443 \u0438\u043B\u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u0443.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "\u041F\u043E\u0438\u0441\u043A\u043E\u0432\u0430\u044F \u0441\u0442\u0440\u043E\u043A\u0430 (\u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435, \u043A\u043E\u043D\u0442\u0430\u043A\u0442, \u0433\u043E\u0440\u043E\u0434)." },
          status: { type: "string", enum: ["active", "prospect", "paused"] }
        }
      },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const q = str(args.query).toLowerCase();
        const st = str(args.status);
        const matches = ws.clients.filter((c) => {
          if (st && c.status !== st) return false;
          if (!q) return true;
          return `${c.name} ${c.contactPerson} ${c.city} ${c.email}`.toLowerCase().includes(q);
        });
        return {
          count: matches.length,
          customers: matches.map((c) => ({
            id: c.id,
            name: c.name,
            contactPerson: c.contactPerson,
            status: c.status,
            segment: c.segment,
            city: c.city,
            ownerId: c.ownerId
          }))
        };
      }
    });
    this.register({
      name: "getCustomer",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u043E\u043B\u043D\u0443\u044E \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0443 \u043A\u043B\u0438\u0435\u043D\u0442\u0430 \u043F\u043E ID.",
      parameters: { type: "object", properties: { clientId: { type: "string" } }, required: ["clientId"] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const client = ws.clients.find((c) => c.id === str(args.clientId));
        if (!client) throw new Error(`\u041A\u043B\u0438\u0435\u043D\u0442 ${str(args.clientId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        return { customer: client, entityId: client.id };
      }
    });
    this.register({
      name: "getCustomerHistory",
      category: "read",
      permissionLevel: "read",
      description: "\u0421\u043A\u0432\u043E\u0437\u043D\u0430\u044F \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u043A\u043B\u0438\u0435\u043D\u0442\u0430: \u0441\u0434\u0435\u043B\u043A\u0438, \u0437\u0430\u043A\u0430\u0437\u044B, \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E, \u043F\u043B\u0430\u0442\u0435\u0436\u0438, \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B, \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0438 \u0438 \u0437\u0430\u043C\u0435\u0442\u043A\u0438.",
      parameters: { type: "object", properties: { clientId: { type: "string" } }, required: ["clientId"] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const cid = str(args.clientId);
        const client = ws.clients.find((c) => c.id === cid);
        if (!client) throw new Error(`\u041A\u043B\u0438\u0435\u043D\u0442 ${cid} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        const orders = ws.orders.filter((o) => o.clientId === cid);
        const orderIds = new Set(orders.map((o) => o.id));
        return {
          entityId: cid,
          client: { id: client.id, name: client.name, status: client.status, interactions: client.interactions },
          deals: ws.deals.filter((d) => d.clientId === cid),
          orders,
          productionJobs: ws.productionJobs.filter((j) => orderIds.has(j.orderId)),
          payments: ws.transactions.filter((t) => t.clientId === cid || t.orderId && orderIds.has(t.orderId)),
          documents: ws.documents.filter((d) => d.clientId === cid || d.orderId && orderIds.has(d.orderId)),
          conversations: ws.ai.conversations.filter((c) => c.clientId === cid)
        };
      }
    });
    this.register({
      name: "searchDeals",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u0438\u0441\u043A \u0441\u0434\u0435\u043B\u043E\u043A \u043F\u043E \u044D\u0442\u0430\u043F\u0443, \u0442\u0435\u043A\u0441\u0442\u0443 \u0438\u043B\u0438 ID \u043A\u043B\u0438\u0435\u043D\u0442\u0430.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string" },
          stage: { type: "string", enum: VALID_DEAL_STAGES },
          clientId: { type: "string" }
        }
      },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const q = str(args.query).toLowerCase();
        const stage = str(args.stage);
        const cid = str(args.clientId);
        const deals = ws.deals.filter((d) => {
          if (stage && d.stage !== stage) return false;
          if (cid && d.clientId !== cid) return false;
          if (!q) return true;
          return `${d.title} ${d.notes}`.toLowerCase().includes(q);
        });
        return { count: deals.length, deals };
      }
    });
    this.register({
      name: "getDeal",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0443 \u0441\u0434\u0435\u043B\u043A\u0438 \u0438 \u0441\u0432\u044F\u0437\u0430\u043D\u043D\u043E\u0433\u043E \u043A\u043B\u0438\u0435\u043D\u0442\u0430/\u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0433\u043E.",
      parameters: { type: "object", properties: { dealId: { type: "string" } }, required: ["dealId"] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const deal = ws.deals.find((d) => d.id === str(args.dealId));
        if (!deal) throw new Error(`\u0421\u0434\u0435\u043B\u043A\u0430 ${str(args.dealId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.`);
        return {
          entityId: deal.id,
          deal,
          client: ws.clients.find((c) => c.id === deal.clientId) ?? null,
          owner: ws.employees.find((e) => e.id === deal.ownerId) ?? null
        };
      }
    });
    this.register({
      name: "getOrder",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0437\u0430\u043A\u0430\u0437 \u043F\u043E ID \u0438\u043B\u0438 \u043D\u043E\u043C\u0435\u0440\u0443.",
      parameters: { type: "object", properties: { orderIdOrNumber: { type: "string" } }, required: ["orderIdOrNumber"] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const key = str(args.orderIdOrNumber);
        const order = ws.orders.find((o) => o.id === key || o.number.toLowerCase() === key.toLowerCase());
        if (!order) throw new Error(`\u0417\u0430\u043A\u0430\u0437 ${key} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        return { entityId: order.id, order };
      }
    });
    this.register({
      name: "getOrderDetails",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u043B\u043D\u044B\u0439 \u0441\u0440\u0435\u0437 \u0437\u0430\u043A\u0430\u0437\u0430: \u043A\u043B\u0438\u0435\u043D\u0442, \u0441\u0434\u0435\u043B\u043A\u0430, \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u043E, \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435, \u043E\u043F\u043B\u0430\u0442\u044B \u0438 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u044B.",
      parameters: { type: "object", properties: { orderId: { type: "string" } }, required: ["orderId"] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const oid = str(args.orderId);
        const order = ws.orders.find((o) => o.id === oid || o.number === oid);
        if (!order) throw new Error(`\u0417\u0430\u043A\u0430\u0437 ${oid} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        const jobs = ws.productionJobs.filter((j) => j.orderId === order.id);
        return {
          entityId: order.id,
          order,
          client: ws.clients.find((c) => c.id === order.clientId) ?? null,
          owner: ws.employees.find((e) => e.id === order.ownerId) ?? null,
          productionJobs: jobs.map((j) => ({
            ...j,
            assignee: ws.employees.find((e) => e.id === j.assigneeId) ?? null
          })),
          payments: ws.transactions.filter((t) => t.orderId === order.id),
          documents: ws.documents.filter((d) => d.orderId === order.id),
          tasks: ws.tasks.filter((t) => t.relatedOrderId === order.id)
        };
      }
    });
    this.register({
      name: "getProductionStatus",
      category: "read",
      permissionLevel: "read",
      description: "\u0421\u043F\u0438\u0441\u043E\u043A \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0445 \u0437\u0430\u0434\u0430\u043D\u0438\u0439, \u0433\u043E\u0442\u043E\u0432\u043D\u043E\u0441\u0442\u044C, \u0441\u0440\u043E\u043A\u0438 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441 \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0445 \u0438\u043D\u0436\u0435\u043D\u0435\u0440\u043E\u0432.",
      parameters: { type: "object", properties: { stage: { type: "string" } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const stage = str(args.stage);
        const jobs = ws.productionJobs.filter((j) => !stage ? true : j.stage === stage);
        return {
          count: jobs.length,
          jobs: jobs.map((j) => ({
            ...j,
            orderNumber: ws.orders.find((o) => o.id === j.orderId)?.number ?? null,
            assignee: ws.employees.find((e) => e.id === j.assigneeId) ?? null
          }))
        };
      }
    });
    this.register({
      name: "getEmployeeWorkload",
      category: "read",
      permissionLevel: "read",
      description: "\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u043E\u0432: \u0441\u0442\u0430\u0442\u0443\u0441 (\u0432 \u0448\u0442\u0430\u0442\u0435/\u0432 \u043E\u0442\u043F\u0443\u0441\u043A\u0435), \u043E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0437\u0430\u0434\u0430\u0447\u0438, \u0430\u043A\u0442\u0438\u0432\u043D\u044B\u0435 \u0441\u0434\u0435\u043B\u043A\u0438 \u0438 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0435 \u0437\u0430\u0434\u0430\u043D\u0438\u044F.",
      parameters: { type: "object", properties: { employeeId: { type: "string" } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const eid = str(args.employeeId);
        const list = ws.employees.filter((e) => !eid ? true : e.id === eid);
        return {
          employees: list.map((e) => ({
            id: e.id,
            name: e.name,
            role: e.role,
            department: e.department,
            status: e.status,
            openTasksCount: ws.tasks.filter((t) => t.assigneeId === e.id && t.status !== "done").length,
            activeDealsCount: ws.deals.filter((d) => d.ownerId === e.id && d.stage !== "won" && d.stage !== "lost").length,
            activeProductionJobs: ws.productionJobs.filter((j) => j.assigneeId === e.id && j.stage !== "done").length
          }))
        };
      }
    });
    this.register({
      name: "getTasks",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0437\u0430\u0434\u0430\u0447\u0438 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438 \u0441 \u0444\u0438\u043B\u044C\u0442\u0440\u043E\u043C \u043F\u043E \u0441\u0442\u0430\u0442\u0443\u0441\u0443, \u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u0443 \u0438\u043B\u0438 \u043C\u043E\u0434\u0443\u043B\u044E.",
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", enum: VALID_TASK_STATUSES },
          priority: { type: "string", enum: VALID_TASK_PRIORITIES },
          moduleId: { type: "string" }
        }
      },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const st = str(args.status);
        const pr = str(args.priority);
        const mod = str(args.moduleId);
        const tasks = ws.tasks.filter((t) => {
          if (st && t.status !== st) return false;
          if (pr && t.priority !== pr) return false;
          if (mod && t.moduleId !== mod) return false;
          return true;
        });
        return { count: tasks.length, tasks };
      }
    });
    this.register({
      name: "getFinanceSummary",
      category: "read",
      permissionLevel: "read",
      description: "\u0421\u0432\u043E\u0434\u043A\u0430 \u0444\u0438\u043D\u0430\u043D\u0441\u043E\u0432: \u0432\u044B\u0440\u0443\u0447\u043A\u0430, \u0440\u0430\u0441\u0445\u043E\u0434\u044B, \u0447\u0438\u0441\u0442\u0430\u044F \u043F\u0440\u0438\u0431\u044B\u043B\u044C, \u043F\u043B\u0430\u043D\u043E\u0432\u044B\u0435 \u043F\u043E\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u044F \u0438 \u0440\u0435\u043D\u0442\u0430\u0431\u0435\u043B\u044C\u043D\u043E\u0441\u0442\u044C.",
      parameters: { type: "object", properties: {} },
      execute: async (db, _args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const completedIncome = ws.transactions.filter((t) => t.type === "income" && t.status === "completed").reduce((s, t) => s + t.amount, 0);
        const completedExpense = ws.transactions.filter((t) => t.type === "expense" && t.status === "completed").reduce((s, t) => s + t.amount, 0);
        const plannedIncome = ws.transactions.filter((t) => t.type === "income" && t.status === "planned").reduce((s, t) => s + t.amount, 0);
        const plannedExpense = ws.transactions.filter((t) => t.type === "expense" && t.status === "planned").reduce((s, t) => s + t.amount, 0);
        const netProfit = completedIncome - completedExpense;
        const marginPercent = completedIncome > 0 ? Number((netProfit / completedIncome * 100).toFixed(1)) : 0;
        return {
          completedIncome,
          completedExpense,
          netProfit,
          marginPercent,
          plannedIncome,
          plannedExpense,
          plannedReceivables: ws.transactions.filter((t) => t.type === "income" && t.status === "planned")
        };
      }
    });
    this.register({
      name: "getCompanyMetrics",
      category: "read",
      permissionLevel: "read",
      description: "\u041E\u0431\u0449\u0438\u0435 \u043A\u043B\u044E\u0447\u0435\u0432\u044B\u0435 \u043C\u0435\u0442\u0440\u0438\u043A\u0438 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438 \u043F\u043E \u043F\u0440\u043E\u0434\u0430\u0436\u0430\u043C, \u0437\u0430\u043A\u0430\u0437\u0430\u043C, \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0443, \u0444\u0438\u043D\u0430\u043D\u0441\u0430\u043C, \u0437\u0430\u0434\u0430\u0447\u0430\u043C \u0438 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439.",
      parameters: { type: "object", properties: {} },
      execute: async (db, _args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const completedIncome = ws.transactions.filter((t) => t.type === "income" && t.status === "completed").reduce((s, t) => s + t.amount, 0);
        const completedExpense = ws.transactions.filter((t) => t.type === "expense" && t.status === "completed").reduce((s, t) => s + t.amount, 0);
        return {
          company: ws.company,
          pipelineAmount: ws.deals.filter((d) => d.stage !== "won" && d.stage !== "lost").reduce((s, d) => s + d.amount, 0),
          activeOrdersCount: ws.orders.filter((o) => o.status !== "shipped" && o.status !== "cancelled").length,
          activeProductionJobsCount: ws.productionJobs.filter((j) => j.stage !== "done").length,
          openTasksCount: ws.tasks.filter((t) => t.status !== "done").length,
          netProfit: completedIncome - completedExpense,
          pendingApprovalsCount: (await db.listApprovals(wsId, "pending")).length,
          queueStats: await db.getQueueStats(wsId)
        };
      }
    });
    this.register({
      name: "searchCompanyDocuments",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u0438\u0441\u043A \u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u0438\u0445 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u043E\u0432, \u0434\u043E\u0433\u043E\u0432\u043E\u0440\u043E\u0432, \u0441\u0447\u0435\u0442\u043E\u0432 \u0438 \u0441\u043F\u0435\u0446\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u0439.",
      parameters: { type: "object", properties: { query: { type: "string" }, category: { type: "string" } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const q = str(args.query).toLowerCase();
        const cat = str(args.category);
        const docs = ws.documents.filter((d) => {
          if (cat && d.category !== cat) return false;
          if (!q) return true;
          return `${d.number} ${d.title} ${d.summary}`.toLowerCase().includes(q);
        });
        return { count: docs.length, documents: docs };
      }
    });
    this.register({
      name: "searchCompanyKnowledge",
      category: "read",
      permissionLevel: "read",
      description: "\u041F\u043E\u0438\u0441\u043A \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D\u043D\u044B\u0445 \u0437\u043D\u0430\u043D\u0438\u0439 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438 \u0438 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u043E\u0439 \u043F\u0430\u043C\u044F\u0442\u0438 Company AI.",
      parameters: { type: "object", properties: { query: { type: "string" }, kind: { type: "string", enum: ["knowledge", "operational", "conversation"] } } },
      execute: async (db, args, _actor, wsId) => {
        const records = await db.listMemory({
          workspaceId: wsId,
          query: str(args.query) || void 0,
          kind: str(args.kind) || void 0,
          limit: 12
        });
        return { count: records.length, records };
      }
    });
    this.register({
      name: "createTask",
      category: "action",
      permissionLevel: "write",
      description: "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043D\u043E\u0432\u0443\u044E \u0440\u0430\u0431\u043E\u0447\u0443\u044E \u0437\u0430\u0434\u0430\u0447\u0443 \u0432 \u043C\u043E\u0434\u0443\u043B\u0435 \u0417\u0430\u0434\u0430\u0447\u0438 \u0438 \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u044B.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          moduleId: { type: "string" },
          assigneeId: { type: "string" },
          priority: { type: "string", enum: VALID_TASK_PRIORITIES },
          dueDate: { type: "string", description: "YYYY-MM-DD" },
          description: { type: "string" },
          relatedOrderId: { type: "string" },
          relatedClientId: { type: "string" },
          reasoning: { type: "string" }
        },
        required: ["title"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const taskId = genId("tsk");
        const assigneeId = str(args.assigneeId) || ws.employees.find((e) => e.status === "active")?.id || "";
        const newTask = {
          id: taskId,
          title: str(args.title, 200),
          moduleId: str(args.moduleId) || "tasks",
          assigneeId,
          status: "todo",
          priority: VALID_TASK_PRIORITIES.includes(str(args.priority)) ? str(args.priority) : "medium",
          dueDate: str(args.dueDate) || new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10),
          relatedOrderId: str(args.relatedOrderId) || void 0,
          relatedClientId: str(args.relatedClientId) || void 0,
          description: str(args.description, 1500) || `\u0421\u043E\u0437\u0434\u0430\u043D\u043E Company AI. ${str(args.reasoning)}`.trim(),
          createdAt: now,
          updatedAt: now
        };
        ws.tasks = [newTask, ...ws.tasks];
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: taskId, task: newTask, summary: `\u0421\u043E\u0437\u0434\u0430\u043D\u0430 \u0437\u0430\u0434\u0430\u0447\u0430 \xAB${newTask.title}\xBB.` };
      }
    });
    this.register({
      name: "updateTask",
      category: "action",
      permissionLevel: "write",
      description: "\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u0442\u0430\u0442\u0443\u0441, \u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442 \u0438\u043B\u0438 \u043E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0435\u0439 \u0437\u0430\u0434\u0430\u0447\u0438.",
      parameters: {
        type: "object",
        properties: {
          taskId: { type: "string" },
          status: { type: "string", enum: VALID_TASK_STATUSES },
          priority: { type: "string", enum: VALID_TASK_PRIORITIES },
          description: { type: "string" },
          reasoning: { type: "string" }
        },
        required: ["taskId"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const tid = str(args.taskId);
        const task = ws.tasks.find((t) => t.id === tid);
        if (!task) throw new Error(`\u0417\u0430\u0434\u0430\u0447\u0430 ${tid} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.`);
        if (str(args.status) && VALID_TASK_STATUSES.includes(str(args.status))) {
          task.status = str(args.status);
        }
        if (str(args.priority) && VALID_TASK_PRIORITIES.includes(str(args.priority))) {
          task.priority = str(args.priority);
        }
        if (str(args.description)) task.description = str(args.description, 1500);
        task.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: tid, task, summary: `\u0417\u0430\u0434\u0430\u0447\u0430 \xAB${task.title}\xBB \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0430.` };
      }
    });
    this.register({
      name: "assignTask",
      category: "action",
      permissionLevel: "write",
      description: "\u041D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0438\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044F \u0437\u0430\u0434\u0430\u0447\u0438.",
      parameters: {
        type: "object",
        properties: { taskId: { type: "string" }, assigneeId: { type: "string" }, reasoning: { type: "string" } },
        required: ["taskId", "assigneeId"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const task = ws.tasks.find((t) => t.id === str(args.taskId));
        if (!task) throw new Error(`\u0417\u0430\u0434\u0430\u0447\u0430 ${str(args.taskId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.`);
        const emp = ws.employees.find((e) => e.id === str(args.assigneeId));
        if (!emp) throw new Error(`\u0421\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A ${str(args.assigneeId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        task.assigneeId = emp.id;
        task.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: task.id, summary: `\u0417\u0430\u0434\u0430\u0447\u0430 \xAB${task.title}\xBB \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0430 \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0443 ${emp.name}.` };
      }
    });
    this.register({
      name: "addCustomerNote",
      category: "action",
      permissionLevel: "write",
      description: "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0437\u0430\u043C\u0435\u0442\u043A\u0443/\u0432\u0437\u0430\u0438\u043C\u043E\u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0432 \u0438\u0441\u0442\u043E\u0440\u0438\u044E \u043A\u043B\u0438\u0435\u043D\u0442\u0430.",
      parameters: {
        type: "object",
        properties: { clientId: { type: "string" }, summary: { type: "string" }, type: { type: "string", enum: ["call", "meeting", "email", "note"] } },
        required: ["clientId", "summary"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const client = ws.clients.find((c) => c.id === str(args.clientId));
        if (!client) throw new Error(`\u041A\u043B\u0438\u0435\u043D\u0442 ${str(args.clientId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        client.interactions = [
          {
            id: genId("int"),
            date: now.slice(0, 10),
            type: ["call", "meeting", "email", "note"].includes(str(args.type)) ? str(args.type) : "note",
            summary: str(args.summary, 600)
          },
          ...client.interactions
        ];
        client.updatedAt = now;
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: client.id, summary: `\u0412 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u0443 \xAB${client.name}\xBB \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0430 \u0437\u0430\u043C\u0435\u0442\u043A\u0430.` };
      }
    });
    this.register({
      name: "createFollowUp",
      category: "action",
      permissionLevel: "write",
      description: "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0437\u0430\u0434\u0430\u0447\u0443 \u043F\u043E\u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0433\u043E \u043A\u043E\u043D\u0442\u0430\u043A\u0442\u0430 (follow-up) \u043F\u043E \u043A\u043B\u0438\u0435\u043D\u0442\u0443 \u0438\u043B\u0438 \u0441\u0434\u0435\u043B\u043A\u0435.",
      parameters: {
        type: "object",
        properties: { clientId: { type: "string" }, title: { type: "string" }, dueDate: { type: "string" }, reasoning: { type: "string" } },
        required: ["clientId", "title"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const client = ws.clients.find((c) => c.id === str(args.clientId));
        if (!client) throw new Error(`\u041A\u043B\u0438\u0435\u043D\u0442 ${str(args.clientId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const taskId = genId("tsk");
        const task = {
          id: taskId,
          title: str(args.title, 200),
          moduleId: "clients",
          assigneeId: client.ownerId || ws.employees.find((e) => e.status === "active")?.id || "",
          status: "todo",
          priority: "medium",
          dueDate: str(args.dueDate) || new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10),
          relatedClientId: client.id,
          description: str(args.reasoning, 1e3) || `Follow-up \u043F\u043E \u043A\u043B\u0438\u0435\u043D\u0442\u0443 ${client.name}.`,
          createdAt: now,
          updatedAt: now
        };
        ws.tasks = [task, ...ws.tasks];
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: taskId, task, summary: `\u0421\u043E\u0437\u0434\u0430\u043D follow-up \xAB${task.title}\xBB \u0434\u043B\u044F ${client.name}.` };
      }
    });
    this.register({
      name: "updateDealStage",
      category: "action",
      permissionLevel: "write",
      description: "\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u044D\u0442\u0430\u043F \u0441\u0434\u0435\u043B\u043A\u0438 \u0432 \u0432\u043E\u0440\u043E\u043D\u043A\u0435 \u043F\u0440\u043E\u0434\u0430\u0436.",
      parameters: {
        type: "object",
        properties: { dealId: { type: "string" }, stage: { type: "string", enum: VALID_DEAL_STAGES }, reasoning: { type: "string" } },
        required: ["dealId", "stage"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const deal = ws.deals.find((d) => d.id === str(args.dealId));
        if (!deal) throw new Error(`\u0421\u0434\u0435\u043B\u043A\u0430 ${str(args.dealId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.`);
        const stage = str(args.stage);
        if (!VALID_DEAL_STAGES.includes(stage)) throw new Error(`\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u044D\u0442\u0430\u043F \u0441\u0434\u0435\u043B\u043A\u0438: ${stage}.`);
        const prevStage = deal.stage;
        deal.stage = stage;
        deal.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: deal.id, summary: `\u042D\u0442\u0430\u043F \u0441\u0434\u0435\u043B\u043A\u0438 \xAB${deal.title}\xBB \u0438\u0437\u043C\u0435\u043D\u0451\u043D: ${prevStage} \u2192 ${stage}.` };
      }
    });
    this.register({
      name: "updateOrderStatus",
      category: "action",
      permissionLevel: "write",
      description: "\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C \u0441\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u043A\u0430\u0437\u0430.",
      parameters: {
        type: "object",
        properties: { orderId: { type: "string" }, status: { type: "string", enum: VALID_ORDER_STATUSES }, reasoning: { type: "string" } },
        required: ["orderId", "status"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const order = ws.orders.find((o) => o.id === str(args.orderId));
        if (!order) throw new Error(`\u0417\u0430\u043A\u0430\u0437 ${str(args.orderId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        const status = str(args.status);
        if (!VALID_ORDER_STATUSES.includes(status)) throw new Error(`\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0441\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u043A\u0430\u0437\u0430: ${status}.`);
        const prev = order.status;
        order.status = status;
        order.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: order.id, summary: `\u0421\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u043A\u0430\u0437\u0430 ${order.number} \u0438\u0437\u043C\u0435\u043D\u0451\u043D: ${prev} \u2192 ${status}.` };
      }
    });
    this.register({
      name: "flagBusinessRisk",
      category: "action",
      permissionLevel: "sensitive",
      requiredCapability: "execute_sensitive",
      description: "\u0417\u0430\u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0432\u044B\u044F\u0432\u043B\u0435\u043D\u043D\u044B\u0439 \u0431\u0438\u0437\u043D\u0435\u0441-\u0440\u0438\u0441\u043A \u0432 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u043E\u0439 \u043F\u0430\u043C\u044F\u0442\u0438 \u0438 \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0432\u044B\u0441\u043E\u043A\u043E\u043F\u0440\u0438\u043E\u0440\u0438\u0442\u0435\u0442\u043D\u0443\u044E \u0437\u0430\u0434\u0430\u0447\u0443 \u0440\u0430\u0437\u0431\u043E\u0440\u0430.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          moduleId: { type: "string" },
          targetEntityId: { type: "string" },
          reasoning: { type: "string" }
        },
        required: ["title", "moduleId", "reasoning"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const taskId = genId("tsk");
        const mem = await db.createMemory({
          workspaceId: wsId,
          kind: "operational",
          category: "\u0412\u044B\u044F\u0432\u043B\u0435\u043D\u043D\u044B\u0439 \u0440\u0438\u0441\u043A",
          title: str(args.title, 180),
          content: str(args.reasoning, 1500),
          verification: "inferred",
          source: "agent:flagBusinessRisk",
          moduleId: str(args.moduleId),
          entityId: str(args.targetEntityId) || null
        });
        ws.tasks = [
          {
            id: taskId,
            title: `[\u0420\u0418\u0421\u041A] ${str(args.title, 160)}`,
            moduleId: str(args.moduleId),
            assigneeId: ws.employees.find((e) => e.status === "active")?.id || "",
            status: "todo",
            priority: "high",
            dueDate: new Date(Date.now() + 864e5).toISOString().slice(0, 10),
            relatedOrderId: str(args.moduleId) === "orders" ? str(args.targetEntityId) || void 0 : void 0,
            description: str(args.reasoning, 1200),
            createdAt: now,
            updatedAt: now
          },
          ...ws.tasks
        ];
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: taskId, memoryId: mem.id, summary: `\u0420\u0438\u0441\u043A \xAB${str(args.title)}\xBB \u0437\u0430\u0444\u0438\u043A\u0441\u0438\u0440\u043E\u0432\u0430\u043D \u0438 \u043F\u0435\u0440\u0435\u0434\u0430\u043D \u0432 \u0440\u0430\u0431\u043E\u0442\u0443.` };
      }
    });
    this.register({
      name: "createApprovalRequest",
      category: "action",
      permissionLevel: "draft",
      description: "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u044F\u0432\u043D\u044B\u0439 \u0437\u0430\u043F\u0440\u043E\u0441 \u043D\u0430 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435 \u0440\u0443\u043A\u043E\u0432\u043E\u0434\u0438\u0442\u0435\u043B\u044F \u0434\u043B\u044F \u0447\u0443\u0432\u0441\u0442\u0432\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0433\u043E \u0438\u043B\u0438 \u0440\u0438\u0441\u043A\u043E\u0432\u0430\u043D\u043D\u043E\u0433\u043E \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          reasoning: { type: "string" },
          moduleId: { type: "string" },
          targetEntityId: { type: "string" },
          permissionLevel: { type: "string", enum: ["write", "workflow", "external_message", "sensitive"] }
        },
        required: ["title", "description", "reasoning", "moduleId"]
      },
      execute: async (db, args, _actor, wsId) => {
        const apr = await db.createApproval({
          workspaceId: wsId,
          source: "chat",
          trigger: "Company AI",
          actionType: "flag_risk",
          permissionLevel: str(args.permissionLevel) || "write",
          title: str(args.title, 200),
          description: str(args.description, 1200),
          reasoning: str(args.reasoning, 1200),
          moduleId: str(args.moduleId),
          targetEntityId: str(args.targetEntityId) || null,
          payload: { title: str(args.title, 200), priority: "high" }
        });
        return { entityId: apr.id, approvalId: apr.id, summary: `\u0417\u0430\u043F\u0440\u043E\u0441 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F ${apr.id} \u0441\u043E\u0437\u0434\u0430\u043D.` };
      }
    });
    this.register({
      name: "getConversation",
      category: "communication",
      permissionLevel: "read",
      description: "\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0441 \u043A\u043B\u0438\u0435\u043D\u0442\u043E\u043C \u043F\u043E ID \u0434\u0438\u0430\u043B\u043E\u0433\u0430.",
      parameters: { type: "object", properties: { conversationId: { type: "string" } }, required: ["conversationId"] },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const conv = ws.ai.conversations.find((c) => c.id === str(args.conversationId));
        if (!conv) throw new Error(`\u0414\u0438\u0430\u043B\u043E\u0433 ${str(args.conversationId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        return { entityId: conv.id, conversation: conv };
      }
    });
    this.register({
      name: "searchConversations",
      category: "communication",
      permissionLevel: "read",
      description: "\u041F\u043E\u0438\u0441\u043A \u0434\u0438\u0430\u043B\u043E\u0433\u043E\u0432 \u0441 \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u043C\u0438 \u043F\u043E \u0441\u0442\u0430\u0442\u0443\u0441\u0443 \u0438\u043B\u0438 \u0442\u0435\u043A\u0441\u0442\u0443.",
      parameters: { type: "object", properties: { status: { type: "string" }, query: { type: "string" } } },
      execute: async (db, args, _actor, wsId) => {
        const ws = (await db.getWorkspace(wsId)).state;
        const st = str(args.status);
        const q = str(args.query).toLowerCase();
        const items = ws.ai.conversations.filter((c) => {
          if (st && c.status !== st) return false;
          if (!q) return true;
          return `${c.subject} ${c.messages.map((m) => m.text).join(" ")}`.toLowerCase().includes(q);
        });
        return { count: items.length, conversations: items };
      }
    });
    this.register({
      name: "classifyIncomingMessage",
      category: "communication",
      permissionLevel: "analyze",
      description: "\u0414\u0435\u0442\u0435\u0440\u043C\u0438\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u0430\u044F \u043A\u043B\u0430\u0441\u0441\u0438\u0444\u0438\u043A\u0430\u0446\u0438\u044F \u043D\u0430\u043C\u0435\u0440\u0435\u043D\u0438\u044F, \u0441\u0440\u043E\u0447\u043D\u043E\u0441\u0442\u0438, \u0442\u043E\u043D\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u0438 \u0438 \u043D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C\u043E\u0441\u0442\u0438 \u044D\u0441\u043A\u0430\u043B\u0430\u0446\u0438\u0438 \u0432\u0445\u043E\u0434\u044F\u0449\u0435\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.",
      parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      execute: (_db, args) => {
        return classifyTextDeterministic(str(args.text, 2e3));
      }
    });
    this.register({
      name: "draftCustomerReply",
      category: "communication",
      permissionLevel: "draft",
      description: "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u043E\u0442\u0432\u0435\u0442\u0430 \u0432 \u0434\u0438\u0430\u043B\u043E\u0433\u0435 \u043A\u043B\u0438\u0435\u043D\u0442\u0430 (\u0431\u0435\u0437 \u0432\u043D\u0435\u0448\u043D\u0435\u0439 \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0438).",
      parameters: {
        type: "object",
        properties: {
          conversationId: { type: "string" },
          draftText: { type: "string" },
          reasoning: { type: "string" }
        },
        required: ["conversationId", "draftText"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const conv = ws.ai.conversations.find((c) => c.id === str(args.conversationId));
        if (!conv) throw new Error(`\u0414\u0438\u0430\u043B\u043E\u0433 ${str(args.conversationId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        conv.messages.push({
          id: genId("msg"),
          direction: "outbound_draft",
          channel: conv.channel,
          authorName: "Company AI (\u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A)",
          text: str(args.draftText, 3e3),
          timestamp: now,
          aiReasoning: str(args.reasoning, 800),
          status: "draft_ready"
        });
        conv.status = "waiting_approval";
        conv.updatedAt = now;
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: conv.id, summary: `\u0427\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u043E\u0442\u0432\u0435\u0442\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u0432 \u0434\u0438\u0430\u043B\u043E\u0433\u0435 ${conv.id} (\u0432\u043D\u0435\u0448\u043D\u044F\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u043A\u0430 \u043D\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u043B\u0430\u0441\u044C).` };
      }
    });
    this.register({
      name: "sendCustomerMessage",
      category: "communication",
      permissionLevel: "external_message",
      requiredCapability: "approve_actions",
      description: "\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043A\u043B\u0438\u0435\u043D\u0442\u0443 \u0447\u0435\u0440\u0435\u0437 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D\u043D\u044B\u0439 \u0432\u043D\u0435\u0448\u043D\u0438\u0439 \u043A\u0430\u043D\u0430\u043B (\u0435\u0441\u043B\u0438 \u043A\u0430\u043D\u0430\u043B \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D \u2014 \u0447\u0435\u0441\u0442\u043D\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E \u0432 CRM).",
      parameters: {
        type: "object",
        properties: {
          conversationId: { type: "string" },
          recipient: { type: "string" },
          subject: { type: "string" },
          text: { type: "string" }
        },
        required: ["conversationId", "text"]
      },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const conv = ws.ai.conversations.find((c) => c.id === str(args.conversationId));
        if (!conv) throw new Error(`\u0414\u0438\u0430\u043B\u043E\u0433 ${str(args.conversationId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.`);
        const channelId = conv.channel === "portal" ? "crm_webhook" : conv.channel;
        const client = ws.clients.find((c) => c.id === conv.clientId);
        const bindings = await db.listChannelBindings(wsId);
        const boundExternalId = bindings.find((b) => b.channel === channelId && b.clientId === conv.clientId)?.externalId;
        const recipient = str(args.recipient) || (channelId === "email" ? client?.email || "" : channelId === "telegram" || channelId === "whatsapp" ? boundExternalId || (channelId === "whatsapp" ? client?.phone?.replace(/[^\d]/g, "") || "" : "") : conv.clientId);
        const delivery = await sendExternalMessage({
          channel: channelId,
          recipient,
          subject: str(args.subject) || conv.subject,
          text: str(args.text, 3e3)
        });
        await db.recordMessageDelivery({
          workspaceId: wsId,
          channel: channelId,
          conversationId: conv.id,
          recipient: recipient || "unknown",
          status: delivery.deliveryStatus,
          externalMessageId: delivery.externalMessageId ?? null,
          error: delivery.error ?? null
        });
        const now = (/* @__PURE__ */ new Date()).toISOString();
        conv.messages.push({
          id: genId("msg"),
          direction: "outbound_local",
          channel: conv.channel,
          authorName: delivery.delivered ? `\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E (${conv.channel.toUpperCase()})` : delivery.deliveryStatus === "failed" ? `\u041E\u0448\u0438\u0431\u043A\u0430 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438 (${conv.channel.toUpperCase()})` : "\u0423\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D\u043D\u044B\u0439 \u043E\u0442\u0432\u0435\u0442 (\u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E, \u043A\u0430\u043D\u0430\u043B \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D)",
          text: str(args.text, 3e3),
          timestamp: now,
          status: "approved_local"
        });
        conv.status = delivery.deliveryStatus === "failed" ? "waiting_approval" : "resolved";
        conv.updatedAt = now;
        await db.saveWorkspace(ws, snap.version, wsId);
        if (delivery.deliveryStatus === "failed") {
          throw new Error(delivery.error || delivery.note);
        }
        return {
          entityId: conv.id,
          deliveredExternally: delivery.delivered,
          providerConfigured: delivery.providerConfigured,
          deliveryStatus: delivery.deliveryStatus,
          externalMessageId: delivery.externalMessageId ?? null,
          summary: delivery.note
        };
      }
    });
    this.register({
      name: "createAutomation",
      category: "automation",
      permissionLevel: "workflow",
      requiredCapability: "manage_automations",
      description: "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043D\u043E\u0432\u043E\u0435 \u043F\u0440\u0430\u0432\u0438\u043B\u043E \u0441\u043E\u0431\u044B\u0442\u0438\u0439\u043D\u043E\u0439 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          trigger: { type: "string" },
          actionSummary: { type: "string" },
          permissionLevel: { type: "string", enum: ["write", "workflow", "external_message", "sensitive"] }
        },
        required: ["name", "trigger", "actionSummary"]
      },
      execute: async (db, args, _actor, wsId) => {
        const VALID_TRIGGERS = /* @__PURE__ */ new Set([
          "new_message",
          "new_lead",
          "deal_status_change",
          "deal_inactivity",
          "new_order",
          "payment_received",
          "payment_overdue",
          "production_delay",
          "task_overdue",
          "customer_complaint",
          "kpi_deviation"
        ]);
        const trigger = str(args.trigger);
        if (!VALID_TRIGGERS.has(trigger)) {
          throw new Error(`\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0440\u0438\u0433\u0433\u0435\u0440 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438: ${trigger}.`);
        }
        const snap = await db.getWorkspace(wsId);
        const ws = snap.state;
        const rule = {
          id: genId("wf"),
          name: str(args.name, 140),
          description: str(args.description, 500) || str(args.actionSummary, 500),
          trigger,
          enabled: true,
          permissionLevel: str(args.permissionLevel) || "write",
          actionType: "create_task",
          actionSummary: str(args.actionSummary, 300),
          autoRunLowRisk: false,
          executionCount: 0
        };
        ws.ai.workflowRules.push(rule);
        await db.saveWorkspace(ws, snap.version, wsId);
        return { entityId: rule.id, rule, summary: `\u0421\u043E\u0437\u0434\u0430\u043D\u043E \u043F\u0440\u0430\u0432\u0438\u043B\u043E \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438 \xAB${rule.name}\xBB.` };
      }
    });
    this.register({
      name: "enableAutomation",
      category: "automation",
      permissionLevel: "workflow",
      requiredCapability: "manage_automations",
      description: "\u0412\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u0438\u043B\u043E \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438.",
      parameters: { type: "object", properties: { ruleId: { type: "string" } }, required: ["ruleId"] },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const rule = snap.state.ai.workflowRules.find((r) => r.id === str(args.ruleId));
        if (!rule) throw new Error(`\u041F\u0440\u0430\u0432\u0438\u043B\u043E ${str(args.ruleId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.`);
        rule.enabled = true;
        await db.saveWorkspace(snap.state, snap.version, wsId);
        return { entityId: rule.id, summary: `\u041F\u0440\u0430\u0432\u0438\u043B\u043E \xAB${rule.name}\xBB \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u043E.` };
      }
    });
    this.register({
      name: "disableAutomation",
      category: "automation",
      permissionLevel: "workflow",
      requiredCapability: "manage_automations",
      description: "\u041E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C (\u043F\u043E\u0441\u0442\u0430\u0432\u0438\u0442\u044C \u043D\u0430 \u043F\u0430\u0443\u0437\u0443) \u043F\u0440\u0430\u0432\u0438\u043B\u043E \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438.",
      parameters: { type: "object", properties: { ruleId: { type: "string" } }, required: ["ruleId"] },
      execute: async (db, args, _actor, wsId) => {
        const snap = await db.getWorkspace(wsId);
        const rule = snap.state.ai.workflowRules.find((r) => r.id === str(args.ruleId));
        if (!rule) throw new Error(`\u041F\u0440\u0430\u0432\u0438\u043B\u043E ${str(args.ruleId)} \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.`);
        rule.enabled = false;
        await db.saveWorkspace(snap.state, snap.version, wsId);
        return { entityId: rule.id, summary: `\u041F\u0440\u0430\u0432\u0438\u043B\u043E \xAB${rule.name}\xBB \u043F\u043E\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043E \u043D\u0430 \u043F\u0430\u0443\u0437\u0443.` };
      }
    });
    this.register({
      name: "getAutomationHistory",
      category: "automation",
      permissionLevel: "read",
      requiredCapability: "read_data",
      description: "\u041F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0436\u0443\u0440\u043D\u0430\u043B \u0437\u0430\u043F\u0443\u0441\u043A\u043E\u0432 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0439 \u0438 \u0448\u0430\u0433\u043E\u0432 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F.",
      parameters: { type: "object", properties: { limit: { type: "number" } } },
      execute: async (db, args, _actor, wsId) => {
        const limit = typeof args.limit === "number" ? args.limit : 25;
        return { runs: await db.listWorkflowRuns(wsId, limit) };
      }
    });
  }
};
var agentToolRegistry = new AgentToolRegistry();

// server/database/postgresConfig.ts
function parseSslSetting(env) {
  const raw = env.SQL_SSL?.trim().toLowerCase();
  if (raw === "true" || raw === "1" || raw === "require" || raw === "verify-full") {
    return {
      rejectUnauthorized: env.SQL_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== "false"
    };
  }
  return false;
}
function inspectStorageEnvironment(env = process.env) {
  const requiredSqlKeys = ["SQL_HOST", "SQL_USER", "SQL_PASSWORD", "SQL_DB_NAME"];
  const requiredPgKeys = ["PGHOST", "PGUSER", "PGPASSWORD", "PGDATABASE"];
  const configuredSql = requiredSqlKeys.filter((k) => Boolean(env[k]?.trim()));
  const configuredPg = requiredPgKeys.filter((k) => Boolean(env[k]?.trim()));
  const hasDatabaseUrl = Boolean(env.DATABASE_URL?.trim());
  const sqlReady = configuredSql.length === requiredSqlKeys.length;
  const pgReady = configuredPg.length === requiredPgKeys.length;
  const isProd = env.NODE_ENV === "production";
  const isCloudRun = Boolean(env.K_SERVICE);
  const configuredSource = sqlReady ? "sql_vars" : hasDatabaseUrl ? "database_url" : pgReady ? "pg_vars" : "none";
  const isProductionPersistenceConfigured = configuredSource !== "none";
  const missingProductionKeys = sqlReady ? [] : requiredSqlKeys.filter((k) => !env[k]?.trim());
  if (isProductionPersistenceConfigured) {
    const labelMap = {
      sql_vars: "Cloud SQL PostgreSQL (SQL_HOST / SQL_USER / SQL_DB_NAME)",
      database_url: "PostgreSQL (DATABASE_URL)",
      pg_vars: "PostgreSQL (PGHOST / PGUSER / PGDATABASE)",
      none: ""
    };
    return {
      mode: "production_postgres",
      isProductionPersistenceConfigured: true,
      configuredSource,
      providerLabel: labelMap[configuredSource],
      warning: null,
      productionStartupError: null,
      configuredEnvKeys: configuredSource === "database_url" ? ["DATABASE_URL"] : configuredSource === "pg_vars" ? [...configuredPg] : [...configuredSql],
      missingProductionKeys: [],
      isCloudRun
    };
  }
  const productionStartupError = isProd ? "CRITICAL STARTUP BLOCKER: NODE_ENV=production \u0442\u0440\u0435\u0431\u0443\u0435\u0442 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0439 PostgreSQL (SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME, DATABASE_URL \u0438\u043B\u0438 PGHOST/PGUSER/PGPASSWORD/PGDATABASE). \u0410\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0439 fallback \u043D\u0430 SQLite \u0432 production \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D." : null;
  return {
    mode: "development_sqlite",
    isProductionPersistenceConfigured: false,
    configuredSource: "none",
    providerLabel: "\u0420\u0435\u0436\u0438\u043C \u0440\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u043A\u0438/\u0434\u0435\u043C\u043E (SQLite WAL)",
    warning: isCloudRun ? "\u041E\u0431\u043D\u0430\u0440\u0443\u0436\u0435\u043D\u043E \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u0435 Cloud Run, \u043D\u043E PostgreSQL \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D. \u041B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 SQLite \u043D\u0435 \u0433\u0430\u0440\u0430\u043D\u0442\u0438\u0440\u0443\u0435\u0442 \u0441\u043E\u0445\u0440\u0430\u043D\u043D\u043E\u0441\u0442\u044C \u0434\u0430\u043D\u043D\u044B\u0445 \u043C\u0435\u0436\u0434\u0443 \u0440\u0435\u0434\u0435\u043F\u043B\u043E\u044F\u043C\u0438 \u0438 \u043D\u0435\u0441\u043A\u043E\u043B\u044C\u043A\u0438\u043C\u0438 \u0438\u043D\u0441\u0442\u0430\u043D\u0441\u0430\u043C\u0438." : "\u0418\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 SQLite (WAL). \u0414\u043B\u044F \u043F\u0440\u043E\u0434\u0430\u043A\u0448\u043D-\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u0435 Cloud SQL PostgreSQL.",
    configuredEnvKeys: [...configuredSql, ...configuredPg],
    missingProductionKeys,
    productionStartupError,
    isCloudRun
  };
}
function assertProductionStorageConfigured(env = process.env) {
  const info = inspectStorageEnvironment(env);
  if (info.productionStartupError) {
    throw new Error(info.productionStartupError);
  }
}
function buildCloudSqlPoolConfig(env = process.env) {
  const info = inspectStorageEnvironment(env);
  if (!info.isProductionPersistenceConfigured) return null;
  const base = {
    ssl: parseSslSetting(env),
    max: Number(env.SQL_POOL_MAX || 10),
    idleTimeoutMillis: Number(env.SQL_IDLE_TIMEOUT_MS || 3e4),
    connectionTimeoutMillis: Number(env.SQL_CONN_TIMEOUT_MS || 1e4)
  };
  if (info.configuredSource === "database_url") {
    return {
      connectionString: env.DATABASE_URL.trim(),
      ...base
    };
  }
  if (info.configuredSource === "pg_vars") {
    return {
      host: env.PGHOST.trim(),
      port: env.PGPORT ? Number(env.PGPORT) : 5432,
      user: env.PGUSER.trim(),
      password: env.PGPASSWORD.trim(),
      database: env.PGDATABASE.trim(),
      ...base
    };
  }
  return {
    host: env.SQL_HOST.trim(),
    port: env.SQL_PORT ? Number(env.SQL_PORT) : 5432,
    user: env.SQL_USER.trim(),
    password: env.SQL_PASSWORD.trim(),
    database: env.SQL_DB_NAME.trim(),
    ...base
  };
}

// server/database/postgresStorage.ts
import crypto4 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import { Pool } from "pg";
function parseJsonCol(val) {
  if (typeof val === "string") return JSON.parse(val);
  return val;
}
function mapPgApprovalRow(r) {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    source: String(r.source),
    trigger: String(r.trigger_text),
    actionType: String(r.action_type),
    permissionLevel: String(r.permission_level),
    title: String(r.title),
    description: String(r.description),
    reasoning: String(r.reasoning),
    moduleId: String(r.module_id),
    targetEntityId: r.target_entity_id ? String(r.target_entity_id) : null,
    payload: parseJsonCol(r.payload_json),
    payloadHash: String(r.payload_hash),
    status: String(r.status),
    resultMessage: r.result_message ? String(r.result_message) : null,
    executedOnce: Boolean(r.executed_once),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
    expiresAt: new Date(String(r.expires_at)).toISOString(),
    decidedBy: r.decided_by ? String(r.decided_by) : null
  };
}
var PostgresCompanyStorage = class {
  constructor(options) {
    this.providerName = "postgres";
    if (options.pool) {
      this.pool = options.pool;
      this.displayTarget = "postgresql://pool";
    } else if (options.config) {
      this.pool = new Pool(options.config);
      const host = options.config.host ?? "connection-string";
      const db = options.config.database ?? "cloudsql";
      this.displayTarget = `postgresql://${host}/${db}`;
    } else {
      throw new Error("PostgresCompanyStorage requires either pool or config.");
    }
    this.schemaPath = options.schemaPath ?? path2.resolve(process.cwd(), "server", "database", "postgresSchema.sql");
  }
  async init() {
    await this.pool.query("SELECT 1 AS ok");
    if (fs2.existsSync(this.schemaPath)) {
      const sql = fs2.readFileSync(this.schemaPath, "utf8");
      await this.pool.query(sql);
    }
    await this.ensureWorkspace(DEFAULT_WORKSPACE_ID, "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F", true);
  }
  async close() {
    await this.pool.end();
  }
  async withTx(fn) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
      throw err;
    } finally {
      client.release();
    }
  }
  async checkHealth() {
    try {
      await this.pool.query("SELECT 1 AS ok");
      const ws = await this.pool.query(
        "SELECT version FROM workspaces WHERE id = $1",
        [DEFAULT_WORKSPACE_ID]
      );
      const bkp = await this.pool.query(
        "SELECT COUNT(*)::text AS cnt FROM backups WHERE workspace_id = $1",
        [DEFAULT_WORKSPACE_ID]
      );
      return {
        ok: true,
        provider: "Cloud SQL PostgreSQL (pg)",
        path: this.displayTarget,
        version: Number(ws.rows[0]?.version ?? 0),
        backupsCount: Number(bkp.rows[0]?.cnt ?? 0)
      };
    } catch (err) {
      return {
        ok: false,
        provider: "Cloud SQL PostgreSQL (pg)",
        path: this.displayTarget,
        version: 0,
        backupsCount: 0,
        error: err instanceof Error ? err.message : "PostgreSQL connection failed"
      };
    }
  }
  async workspaceExists(workspaceId) {
    const res = await this.pool.query("SELECT 1 FROM workspaces WHERE id = $1", [workspaceId]);
    return res.rows.length > 0;
  }
  async listActiveWorkspaceIds() {
    const res = await this.pool.query("SELECT id FROM workspaces ORDER BY id ASC");
    return res.rows.map((r) => String(r.id));
  }
  async ensureWorkspace(workspaceId, name = "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F", useEmptySeed = false) {
    const existing = await this.pool.query("SELECT id FROM workspaces WHERE id = $1", [workspaceId]);
    if (existing.rows.length > 0) return;
    const state = useEmptySeed ? { ...createSeedWorkspace(), deals: [], clients: [], orders: [], tasks: [], productionJobs: [] } : createSeedWorkspace();
    state.company.name = name;
    await this.pool.query(
      "INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES ($1, $2, 1, $3::jsonb, $4) ON CONFLICT (id) DO NOTHING",
      [workspaceId, name.slice(0, 120), JSON.stringify(state), (/* @__PURE__ */ new Date()).toISOString()]
    );
  }
  async getWorkspace(workspaceId = DEFAULT_WORKSPACE_ID) {
    const res = await this.pool.query("SELECT id, version, state_json, updated_at FROM workspaces WHERE id = $1", [workspaceId]);
    if (res.rows.length === 0) {
      throw new Error(`\u0420\u0430\u0431\u043E\u0447\u0430\u044F \u043E\u0431\u043B\u0430\u0441\u0442\u044C "${workspaceId}" \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.`);
    }
    const row = res.rows[0];
    const parsed = parseJsonCol(row.state_json);
    const serverApprovals = await this.listApprovals(workspaceId);
    parsed.version = Number(row.version);
    parsed.ai = {
      ...parsed.ai,
      approvals: serverApprovals.map(toFrontendApproval)
    };
    return {
      workspaceId: String(row.id),
      version: Number(row.version),
      state: parsed,
      updatedAt: new Date(String(row.updated_at)).toISOString()
    };
  }
  async saveWorkspace(state, expectedVersion, workspaceId = DEFAULT_WORKSPACE_ID) {
    if (!validateWorkspaceState(state)) {
      throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0430 WorkspaceState.");
    }
    return this.withTx(async (client) => {
      const curRes = await client.query(
        "SELECT version, state_json FROM workspaces WHERE id = $1 FOR UPDATE",
        [workspaceId]
      );
      if (curRes.rows.length === 0) {
        throw new Error(`\u0420\u0430\u0431\u043E\u0447\u0430\u044F \u043E\u0431\u043B\u0430\u0441\u0442\u044C "${workspaceId}" \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.`);
      }
      const currentVersion = Number(curRes.rows[0].version);
      if (typeof expectedVersion === "number" && expectedVersion !== currentVersion) {
        throw new ConflictError(
          `\u041A\u043E\u043D\u0444\u043B\u0438\u043A\u0442 \u0432\u0435\u0440\u0441\u0438\u0439 (\u043E\u0436\u0438\u0434\u0430\u043B\u0430\u0441\u044C v${expectedVersion}, \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 v${currentVersion}).`,
          currentVersion
        );
      }
      const nextVersion = currentVersion + 1;
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const aprRows = await client.query(
        "SELECT * FROM approvals WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200",
        [workspaceId]
      );
      const authApprovals = aprRows.rows.map(mapPgApprovalRow).map(toFrontendApproval);
      const companyName = (state.company?.name || "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F").slice(0, 120);
      const stateToSave = {
        ...state,
        version: nextVersion,
        lastUpdatedAt: now,
        ai: {
          ...state.ai,
          approvals: authApprovals
        }
      };
      await client.query(
        "UPDATE workspaces SET name = $1, version = $2, state_json = $3::jsonb, updated_at = $4 WHERE id = $5",
        [companyName, nextVersion, JSON.stringify(stateToSave), now, workspaceId]
      );
      return { workspaceId, version: nextVersion, state: stateToSave, updatedAt: now };
    });
  }
  async createBackup(reason, workspaceId = DEFAULT_WORKSPACE_ID) {
    const snap = await this.getWorkspace(workspaceId);
    const id = genId("bkp");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    await this.pool.query(
      "INSERT INTO backups (id, workspace_id, version, reason, state_json, created_at) VALUES ($1, $2, $3, $4, $5::jsonb, $6)",
      [id, workspaceId, snap.version, reason.slice(0, 200), JSON.stringify(snap.state), now]
    );
    return { id, workspaceId, version: snap.version, reason, createdAt: now };
  }
  async listBackups(workspaceId = DEFAULT_WORKSPACE_ID, limit = 20) {
    const res = await this.pool.query(
      "SELECT id, workspace_id, version, reason, created_at FROM backups WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2",
      [workspaceId, limit]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      version: Number(r.version),
      reason: String(r.reason),
      createdAt: new Date(String(r.created_at)).toISOString()
    }));
  }
  async importWorkspaceWithBackup(incomingState, actorId, workspaceId = DEFAULT_WORKSPACE_ID) {
    if (!validateWorkspaceState(incomingState)) {
      throw new Error("\u041E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E: \u0438\u043C\u043F\u043E\u0440\u0442\u0438\u0440\u0443\u0435\u043C\u044B\u0439 \u0444\u0430\u0439\u043B \u043D\u0435 \u043F\u0440\u043E\u0448\u0451\u043B \u0432\u0430\u043B\u0438\u0434\u0430\u0446\u0438\u044E \u0441\u0445\u0435\u043C\u044B WorkspaceState.");
    }
    const backup = await this.createBackup(`\u041F\u0435\u0440\u0435\u0434 \u0438\u043C\u043F\u043E\u0440\u0442\u043E\u043C JSON (${actorId})`, workspaceId);
    const current = await this.getWorkspace(workspaceId);
    const saved = await this.saveWorkspace(incomingState, current.version, workspaceId);
    await this.appendAudit({
      workspaceId,
      actorType: "user",
      actorId,
      initiatingEvent: "workspace_import",
      targetModule: "company",
      targetEntityId: null,
      operation: "import_workspace",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: null,
      payloadHash: canonicalHash(incomingState.company),
      status: "ok",
      resultSummary: `\u0418\u043C\u043F\u043E\u0440\u0442\u0438\u0440\u043E\u0432\u0430\u043D \u0441\u043D\u0438\u043C\u043E\u043A \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438. \u0421\u043E\u0437\u0434\u0430\u043D\u0430 \u0440\u0435\u0437\u0435\u0440\u0432\u043D\u0430\u044F \u043A\u043E\u043F\u0438\u044F ${backup.id} (v${backup.version}).`,
      errorMessage: null
    });
    return saved;
  }
  async resetWorkspaceWithBackup(actorId, workspaceId = DEFAULT_WORKSPACE_ID) {
    const backup = await this.createBackup(`\u041F\u0435\u0440\u0435\u0434 \u0441\u0431\u0440\u043E\u0441\u043E\u043C \u0434\u0430\u043D\u043D\u044B\u0445 (${actorId})`, workspaceId);
    const current = await this.getWorkspace(workspaceId);
    const seed = createSeedWorkspace();
    const saved = await this.saveWorkspace(seed, current.version, workspaceId);
    await this.appendAudit({
      workspaceId,
      actorType: "user",
      actorId,
      initiatingEvent: "workspace_reset",
      targetModule: "company",
      targetEntityId: null,
      operation: "reset_workspace",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: null,
      payloadHash: null,
      status: "ok",
      resultSummary: `\u0420\u0430\u0431\u043E\u0447\u0430\u044F \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u0441\u0431\u0440\u043E\u0448\u0435\u043D\u0430 \u0434\u043E \u0434\u0435\u043C\u043E\u043D\u0441\u0442\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u043E\u0439 \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u044B. \u0421\u043E\u0437\u0434\u0430\u043D\u0430 \u0440\u0435\u0437\u0435\u0440\u0432\u043D\u0430\u044F \u043A\u043E\u043F\u0438\u044F ${backup.id}.`,
      errorMessage: null
    });
    return saved;
  }
  async listMemory(params) {
    const wsId = params.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const clauses = ["workspace_id = $1"];
    const args = [wsId];
    if (params.kind) {
      args.push(params.kind);
      clauses.push(`kind = $${args.length}`);
    }
    if (params.moduleId) {
      args.push(params.moduleId);
      clauses.push(`module_id = $${args.length}`);
    }
    if (params.query?.trim()) {
      const q = `%${params.query.trim().toLowerCase()}%`;
      args.push(q);
      const idx = args.length;
      clauses.push(`(LOWER(title) LIKE $${idx} OR LOWER(content) LIKE $${idx} OR LOWER(category) LIKE $${idx})`);
    }
    args.push(Math.min(Math.max(params.limit ?? 50, 1), 200));
    const sql = `SELECT * FROM company_memory WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC LIMIT $${args.length}`;
    const res = await this.pool.query(sql, args);
    return res.rows.map(mapMemoryRow);
  }
  async retrieveRelevantMemory(queryText, workspaceId = DEFAULT_WORKSPACE_ID, limit = 6) {
    const tokens = queryText.toLowerCase().split(/[\s,.;:!?()]+/).map((t) => t.trim()).filter((t) => t.length >= 3).slice(0, 6);
    const all = await this.listMemory({ workspaceId, limit: 150 });
    if (tokens.length === 0) return all.slice(0, limit);
    return all.map((rec) => {
      const hay = `${rec.title} ${rec.content} ${rec.category} ${rec.moduleId ?? ""}`.toLowerCase();
      const hits = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
      const trustBonus = rec.verification === "confirmed" ? 0.5 : 0;
      return { rec, score: hits + trustBonus };
    }).filter((item) => item.score >= 1).sort((a, b) => b.score - a.score).slice(0, limit).map((item) => item.rec);
  }
  async createMemory(input) {
    const id = genId("mem");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    await this.pool.query(
      `INSERT INTO company_memory (id, workspace_id, kind, category, title, content, verification, source, module_id, entity_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        id,
        wsId,
        input.kind,
        input.category.trim().slice(0, 80),
        input.title.trim().slice(0, 180),
        input.content.trim().slice(0, 3e3),
        input.verification,
        input.source.trim().slice(0, 120),
        input.moduleId ?? null,
        input.entityId ?? null,
        now,
        now
      ]
    );
    return {
      id,
      workspaceId: wsId,
      kind: input.kind,
      category: input.category,
      title: input.title,
      content: input.content,
      verification: input.verification,
      source: input.source,
      moduleId: input.moduleId ?? null,
      entityId: input.entityId ?? null,
      createdAt: now,
      updatedAt: now
    };
  }
  async updateMemory(id, patch, workspaceId = DEFAULT_WORKSPACE_ID) {
    const existingRes = await this.pool.query(
      "SELECT * FROM company_memory WHERE id = $1 AND workspace_id = $2",
      [id, workspaceId]
    );
    if (existingRes.rows.length === 0) return null;
    const prev = mapMemoryRow(existingRes.rows[0]);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const next = {
      title: patch.title?.trim().slice(0, 180) || prev.title,
      content: patch.content?.trim().slice(0, 3e3) || prev.content,
      category: patch.category?.trim().slice(0, 80) || prev.category,
      verification: patch.verification ?? prev.verification
    };
    await this.pool.query(
      "UPDATE company_memory SET title = $1, content = $2, category = $3, verification = $4, updated_at = $5 WHERE id = $6 AND workspace_id = $7",
      [next.title, next.content, next.category, next.verification, now, id, workspaceId]
    );
    return { ...prev, ...next, updatedAt: now };
  }
  async deleteMemory(id, workspaceId = DEFAULT_WORKSPACE_ID) {
    const res = await this.pool.query(
      "DELETE FROM company_memory WHERE id = $1 AND workspace_id = $2",
      [id, workspaceId]
    );
    return Number(res.rowCount ?? 0) > 0;
  }
  async enqueueEvent(input) {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const idemKey = input.idempotencyKey || `${wsId}:${input.type}:${input.entityId ?? "none"}:${sha256(input.title).slice(0, 12)}:${Math.floor(Date.now() / 6e4)}`;
    const existing = await this.pool.query(
      "SELECT * FROM events WHERE idempotency_key = $1",
      [idemKey]
    );
    if (existing.rows.length > 0) {
      return { event: mapEventRow(existing.rows[0]), deduplicated: true };
    }
    const id = genId("evt");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const maxAttempts = input.maxAttempts ?? 3;
    const payload = input.payload ?? {};
    await this.pool.query(
      `INSERT INTO events
       (id, workspace_id, idempotency_key, type, severity, title, description, module_id, entity_id, responsible_employee_id, payload_json, status, attempts, max_attempts, next_run_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,'pending',0,$12,$13,$14)`,
      [
        id,
        wsId,
        idemKey,
        input.type,
        input.severity,
        input.title.slice(0, 200),
        input.description.slice(0, 2e3),
        input.moduleId,
        input.entityId ?? null,
        input.responsibleEmployeeId ?? null,
        JSON.stringify(payload),
        maxAttempts,
        now,
        now
      ]
    );
    return {
      event: {
        id,
        workspaceId: wsId,
        idempotencyKey: idemKey,
        type: input.type,
        severity: input.severity,
        title: input.title,
        description: input.description,
        moduleId: input.moduleId,
        entityId: input.entityId ?? null,
        responsibleEmployeeId: input.responsibleEmployeeId ?? null,
        payload,
        status: "pending",
        attempts: 0,
        maxAttempts,
        nextRunAt: now,
        lastError: null,
        createdAt: now,
        processedAt: null
      },
      deduplicated: false
    };
  }
  async recoverStuckEvents(nowIso = (/* @__PURE__ */ new Date()).toISOString()) {
    const res = await this.pool.query(
      `UPDATE events
       SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL
       WHERE status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= $1)`,
      [nowIso]
    );
    return Number(res.rowCount ?? 0);
  }
  async claimNextPendingEvent(nowIso = (/* @__PURE__ */ new Date()).toISOString(), leaseOwner = "default-worker", leaseDurationMs = 12e4) {
    const leaseExpires = new Date(Date.parse(nowIso) + leaseDurationMs).toISOString();
    const res = await this.pool.query(
      `WITH candidate AS (
         SELECT id FROM events
         WHERE (status = 'pending' AND next_run_at <= $1)
            OR (status = 'processing' AND (lease_expires_at IS NULL OR lease_expires_at <= $1))
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE events e
       SET status = 'processing',
           attempts = e.attempts + 1,
           lease_owner = $2,
           lease_expires_at = $3
       FROM candidate
       WHERE e.id = candidate.id
       RETURNING e.*`,
      [nowIso, leaseOwner, leaseExpires]
    );
    if (res.rows.length === 0) return null;
    return mapEventRow(res.rows[0]);
  }
  async completeEvent(id) {
    await this.pool.query(
      "UPDATE events SET status = 'completed', processed_at = $1, last_error = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = $2",
      [(/* @__PURE__ */ new Date()).toISOString(), id]
    );
  }
  async failEvent(id, errorMessage) {
    const res = await this.pool.query(
      "SELECT attempts, max_attempts FROM events WHERE id = $1",
      [id]
    );
    if (res.rows.length === 0) return "dead_letter";
    const row = res.rows[0];
    const exhausted = Number(row.attempts) >= Number(row.max_attempts);
    const nextStatus = exhausted ? "dead_letter" : "pending";
    const backoffMs = Math.min(6e4, 5e3 * Math.pow(2, Math.max(0, Number(row.attempts) - 1)));
    const nextRunAt = new Date(Date.now() + backoffMs).toISOString();
    await this.pool.query(
      "UPDATE events SET status = $1, last_error = $2, next_run_at = $3, lease_owner = NULL, lease_expires_at = NULL WHERE id = $4",
      [nextStatus, errorMessage.slice(0, 600), nextRunAt, id]
    );
    return nextStatus;
  }
  async listEvents(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50) {
    const res = await this.pool.query(
      "SELECT * FROM events WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2",
      [workspaceId, Math.min(Math.max(limit, 1), 200)]
    );
    return res.rows.map(mapEventRow);
  }
  async getEventById(id) {
    const res = await this.pool.query("SELECT * FROM events WHERE id = $1", [id]);
    return res.rows[0] ? mapEventRow(res.rows[0]) : null;
  }
  async getQueueStats(workspaceId = DEFAULT_WORKSPACE_ID) {
    const counts = await this.pool.query(
      "SELECT status, COUNT(*)::text AS cnt FROM events WHERE workspace_id = $1 GROUP BY status",
      [workspaceId]
    );
    const map = new Map(counts.rows.map((r) => [String(r.status), Number(r.cnt)]));
    const last = await this.pool.query(
      "SELECT processed_at FROM events WHERE workspace_id = $1 AND status = 'completed' ORDER BY processed_at DESC LIMIT 1",
      [workspaceId]
    );
    return {
      pending: map.get("pending") ?? 0,
      processing: map.get("processing") ?? 0,
      completed: map.get("completed") ?? 0,
      deadLetter: map.get("dead_letter") ?? 0,
      lastProcessedAt: last.rows[0]?.processed_at ? new Date(String(last.rows[0].processed_at)).toISOString() : null
    };
  }
  async recordWorkflowRun(run) {
    const id = genId("wfr");
    await this.pool.query(
      `INSERT INTO workflow_runs (id, workspace_id, event_id, rule_id, rule_name, status, steps_json, error, started_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
      [
        id,
        run.workspaceId,
        run.eventId,
        run.ruleId,
        run.ruleName,
        run.status,
        JSON.stringify(run.steps),
        run.error,
        run.startedAt,
        run.completedAt
      ]
    );
    return { id, ...run };
  }
  async listWorkflowRuns(workspaceId = DEFAULT_WORKSPACE_ID, limit = 50) {
    const res = await this.pool.query(
      "SELECT * FROM workflow_runs WHERE workspace_id = $1 ORDER BY started_at DESC LIMIT $2",
      [workspaceId, Math.min(Math.max(limit, 1), 200)]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      eventId: String(r.event_id),
      ruleId: String(r.rule_id),
      ruleName: String(r.rule_name),
      status: String(r.status),
      steps: parseJsonCol(r.steps_json),
      error: r.error ? String(r.error) : null,
      startedAt: new Date(String(r.started_at)).toISOString(),
      completedAt: r.completed_at ? new Date(String(r.completed_at)).toISOString() : null
    }));
  }
  async createApproval(input) {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const id = genId("apr");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const expiresAt = new Date(Date.now() + (input.ttlHours ?? 24) * 60 * 60 * 1e3).toISOString();
    const payloadHash = canonicalHash({
      actionType: input.actionType,
      targetEntityId: input.targetEntityId ?? null,
      payload: input.payload
    });
    await this.pool.query(
      `INSERT INTO approvals
       (id, workspace_id, source, trigger_text, action_type, permission_level, title, description, reasoning, module_id, target_entity_id, payload_json, payload_hash, status, executed_once, created_at, updated_at, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,'pending',FALSE,$14,$15,$16)`,
      [
        id,
        wsId,
        input.source,
        input.trigger,
        input.actionType,
        input.permissionLevel,
        input.title,
        input.description,
        input.reasoning,
        input.moduleId,
        input.targetEntityId ?? null,
        JSON.stringify(input.payload),
        payloadHash,
        now,
        now,
        expiresAt
      ]
    );
    return {
      id,
      workspaceId: wsId,
      source: input.source,
      trigger: input.trigger,
      actionType: input.actionType,
      permissionLevel: input.permissionLevel,
      title: input.title,
      description: input.description,
      reasoning: input.reasoning,
      moduleId: input.moduleId,
      targetEntityId: input.targetEntityId ?? null,
      payload: input.payload,
      payloadHash,
      status: "pending",
      resultMessage: null,
      executedOnce: false,
      createdAt: now,
      updatedAt: now,
      expiresAt,
      decidedBy: null
    };
  }
  async getApproval(id, workspaceId) {
    const res = workspaceId ? await this.pool.query(
      "SELECT * FROM approvals WHERE id = $1 AND workspace_id = $2",
      [id, workspaceId]
    ) : await this.pool.query("SELECT * FROM approvals WHERE id = $1", [id]);
    return res.rows[0] ? mapPgApprovalRow(res.rows[0]) : null;
  }
  async listApprovals(workspaceId = DEFAULT_WORKSPACE_ID, status) {
    const res = status ? await this.pool.query(
      "SELECT * FROM approvals WHERE workspace_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 200",
      [workspaceId, status]
    ) : await this.pool.query(
      "SELECT * FROM approvals WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 200",
      [workspaceId]
    );
    return res.rows.map(mapPgApprovalRow);
  }
  async claimApprovalForExecution(id, workspaceId, decidedBy) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const res = await this.pool.query(
      `UPDATE approvals
       SET status = 'executing', executed_once = TRUE, decided_by = $1, updated_at = $2
       WHERE id = $3 AND workspace_id = $4 AND status = 'pending' AND executed_once = FALSE AND expires_at >= $2`,
      [decidedBy, now, id, workspaceId]
    );
    return Number(res.rowCount ?? 0) === 1;
  }
  async finalizeApprovalExecution(params) {
    const res = await this.pool.query(
      `UPDATE approvals
       SET status = $1, result_message = $2, updated_at = $3
       WHERE id = $4 AND workspace_id = $5 AND status = 'executing'`,
      [params.finalStatus, params.resultMessage.slice(0, 1e3), (/* @__PURE__ */ new Date()).toISOString(), params.id, params.workspaceId]
    );
    return Number(res.rowCount ?? 0) === 1;
  }
  async markApprovalStatus(params) {
    const expected = Array.isArray(params.expectedStatus) ? params.expectedStatus : [params.expectedStatus];
    const res = await this.pool.query(
      `UPDATE approvals
       SET status = $1, result_message = $2, decided_by = $3, updated_at = $4
       WHERE id = $5 AND workspace_id = $6 AND status = ANY($7::text[])`,
      [
        params.nextStatus,
        params.resultMessage.slice(0, 1e3),
        params.decidedBy,
        (/* @__PURE__ */ new Date()).toISOString(),
        params.id,
        params.workspaceId,
        expected
      ]
    );
    return Number(res.rowCount ?? 0) === 1;
  }
  async resolveManualRecovery(params) {
    return this.markApprovalStatus({
      id: params.id,
      workspaceId: params.workspaceId,
      expectedStatus: ["failed", "requires_manual_recovery"],
      nextStatus: params.resolution,
      resultMessage: `\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u043E \u0432\u0440\u0443\u0447\u043D\u0443\u044E (${params.resolvedBy}): ${params.note.slice(0, 400)}`,
      decidedBy: params.resolvedBy
    });
  }
  async recoverStuckExecutingApprovals(staleBeforeIso = (/* @__PURE__ */ new Date()).toISOString(), workspaceId) {
    const res = workspaceId ? await this.pool.query(
      `UPDATE approvals
           SET status = 'requires_manual_recovery',
               result_message = '\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u0435\u0440\u0432\u0430\u043D\u043E \u0441\u0431\u043E\u0435\u043C \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u0430 (\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0440\u0443\u0447\u043D\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430).',
               updated_at = $1
           WHERE workspace_id = $2 AND status = 'executing' AND updated_at <= $3`,
      [(/* @__PURE__ */ new Date()).toISOString(), workspaceId, staleBeforeIso]
    ) : await this.pool.query(
      `UPDATE approvals
           SET status = 'requires_manual_recovery',
               result_message = '\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u0435\u0440\u0432\u0430\u043D\u043E \u0441\u0431\u043E\u0435\u043C \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u0430 (\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0440\u0443\u0447\u043D\u0430\u044F \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0430).',
               updated_at = $1
           WHERE status = 'executing' AND updated_at <= $2`,
      [(/* @__PURE__ */ new Date()).toISOString(), staleBeforeIso]
    );
    return Number(res.rowCount ?? 0);
  }
  async appendAudit(entry) {
    const id = genId("iaud");
    const timestamp = (/* @__PURE__ */ new Date()).toISOString();
    await this.pool.query(
      `INSERT INTO immutable_audit
       (id, workspace_id, timestamp, actor_type, actor_id, initiating_event, target_module, target_entity_id, operation, permission_level, permission_decision, approval_id, payload_hash, status, result_summary, error_message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        id,
        entry.workspaceId,
        timestamp,
        entry.actorType,
        entry.actorId,
        entry.initiatingEvent.slice(0, 200),
        entry.targetModule,
        entry.targetEntityId,
        entry.operation,
        entry.permissionLevel,
        entry.permissionDecision,
        entry.approvalId,
        entry.payloadHash,
        entry.status,
        entry.resultSummary.slice(0, 1e3),
        entry.errorMessage ? entry.errorMessage.slice(0, 1e3) : null
      ]
    );
    return { id, timestamp, ...entry };
  }
  async listAudit(workspaceId = DEFAULT_WORKSPACE_ID, limit = 100) {
    const res = await this.pool.query(
      "SELECT * FROM immutable_audit WHERE workspace_id = $1 ORDER BY timestamp DESC LIMIT $2",
      [workspaceId, Math.min(Math.max(limit, 1), 300)]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      timestamp: new Date(String(r.timestamp)).toISOString(),
      actorType: String(r.actor_type),
      actorId: String(r.actor_id),
      initiatingEvent: String(r.initiating_event),
      targetModule: String(r.target_module),
      targetEntityId: r.target_entity_id ? String(r.target_entity_id) : null,
      operation: String(r.operation),
      permissionLevel: String(r.permission_level),
      permissionDecision: String(r.permission_decision),
      approvalId: r.approval_id ? String(r.approval_id) : null,
      payloadHash: r.payload_hash ? String(r.payload_hash) : null,
      status: String(r.status),
      resultSummary: String(r.result_summary),
      errorMessage: r.error_message ? String(r.error_message) : null
    }));
  }
  async getIdempotencyResult(key, workspaceId) {
    const res = workspaceId ? await this.pool.query(
      "SELECT result_json FROM idempotency_keys WHERE key = $1 AND workspace_id = $2",
      [key, workspaceId]
    ) : await this.pool.query(
      "SELECT result_json FROM idempotency_keys WHERE key = $1",
      [key]
    );
    return res.rows[0] ? parseJsonCol(res.rows[0].result_json) : null;
  }
  async storeIdempotencyResult(key, workspaceId, result) {
    await this.pool.query(
      "INSERT INTO idempotency_keys (key, workspace_id, result_json, created_at) VALUES ($1,$2,$3::jsonb,$4) ON CONFLICT (key) DO NOTHING",
      [key, workspaceId, JSON.stringify(result), (/* @__PURE__ */ new Date()).toISOString()]
    );
  }
  async registerWebhookMessage(externalMessageId, channel, workspaceId = DEFAULT_WORKSPACE_ID) {
    const res = await this.pool.query(
      "INSERT INTO provider_webhooks (workspace_id, channel, external_message_id, received_at) VALUES ($1,$2,$3,$4) ON CONFLICT (workspace_id, channel, external_message_id) DO NOTHING",
      [workspaceId, channel, externalMessageId, (/* @__PURE__ */ new Date()).toISOString()]
    );
    return Number(res.rowCount ?? 0) === 1;
  }
  async quarantineWebhookMessage(input) {
    const id = genId("wq");
    const receivedAt = (/* @__PURE__ */ new Date()).toISOString();
    await this.pool.query(
      `INSERT INTO webhook_quarantine (id, channel, external_message_id, sender_external_id, reason, payload_json, received_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [
        id,
        input.channel,
        input.externalMessageId.slice(0, 200),
        input.senderExternalId.slice(0, 200),
        input.reason.slice(0, 160),
        JSON.stringify(input.payload ?? {}),
        receivedAt
      ]
    );
    return {
      id,
      channel: input.channel,
      externalMessageId: input.externalMessageId,
      senderExternalId: input.senderExternalId,
      reason: input.reason,
      payload: input.payload,
      receivedAt
    };
  }
  async listWebhookQuarantine(limit = 50) {
    const res = await this.pool.query(
      "SELECT * FROM webhook_quarantine ORDER BY received_at DESC LIMIT $1",
      [Math.min(Math.max(limit, 1), 200)]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      channel: String(r.channel),
      externalMessageId: String(r.external_message_id),
      senderExternalId: String(r.sender_external_id),
      reason: String(r.reason),
      payload: parseJsonCol(r.payload_json),
      receivedAt: new Date(String(r.received_at)).toISOString()
    }));
  }
  async bindChannelClient(workspaceId, channel, externalId, clientId) {
    await this.pool.query(
      `INSERT INTO channel_bindings (id, workspace_id, channel, external_id, client_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (workspace_id, channel, external_id) DO UPDATE SET client_id = EXCLUDED.client_id`,
      [genId("chb"), workspaceId, channel, externalId.trim(), clientId, (/* @__PURE__ */ new Date()).toISOString()]
    );
  }
  async findClientByChannelExternalId(channel, externalId, workspaceId) {
    if (workspaceId) {
      const res2 = await this.pool.query(
        "SELECT workspace_id, client_id FROM channel_bindings WHERE workspace_id = $1 AND channel = $2 AND external_id = $3",
        [workspaceId, channel, externalId.trim()]
      );
      return res2.rows[0] ? { workspaceId: res2.rows[0].workspace_id, clientId: res2.rows[0].client_id } : null;
    }
    const res = await this.pool.query(
      "SELECT workspace_id, client_id FROM channel_bindings WHERE channel = $1 AND external_id = $2 LIMIT 2",
      [channel, externalId.trim()]
    );
    if (res.rows.length !== 1) return null;
    return { workspaceId: res.rows[0].workspace_id, clientId: res.rows[0].client_id };
  }
  async resolveWebhookTarget(params) {
    if (params.explicitWorkspaceId) {
      if (!await this.workspaceExists(params.explicitWorkspaceId)) {
        return { resolved: false, reason: "unknown_workspace" };
      }
      const binding = await this.findClientByChannelExternalId(
        params.channel,
        params.senderExternalId,
        params.explicitWorkspaceId
      );
      if (binding) {
        if (params.payloadClientId && params.payloadClientId !== binding.clientId) {
          return { resolved: false, reason: "client_mismatch" };
        }
        return {
          resolved: true,
          workspaceId: binding.workspaceId,
          clientId: binding.clientId,
          matchedBinding: true
        };
      }
      if (params.payloadClientId) {
        const snap = await this.getWorkspace(params.explicitWorkspaceId);
        const owns = snap.state.clients.some((c) => c.id === params.payloadClientId);
        if (!owns) return { resolved: false, reason: "client_mismatch" };
        return {
          resolved: true,
          workspaceId: params.explicitWorkspaceId,
          clientId: params.payloadClientId,
          matchedBinding: false
        };
      }
      return { resolved: false, reason: "unbound_external_sender" };
    }
    const res = await this.pool.query(
      "SELECT workspace_id, client_id FROM channel_bindings WHERE channel = $1 AND external_id = $2 LIMIT 2",
      [params.channel, params.senderExternalId.trim()]
    );
    if (res.rows.length === 0) return { resolved: false, reason: "unbound_external_sender" };
    if (res.rows.length > 1) return { resolved: false, reason: "ambiguous_multi_tenant_sender" };
    if (params.payloadClientId && params.payloadClientId !== res.rows[0].client_id) {
      return { resolved: false, reason: "client_mismatch" };
    }
    return {
      resolved: true,
      workspaceId: res.rows[0].workspace_id,
      clientId: res.rows[0].client_id,
      matchedBinding: true
    };
  }
  async listChannelBindings(workspaceId) {
    const res = await this.pool.query(
      "SELECT id, channel, external_id, client_id, created_at FROM channel_bindings WHERE workspace_id = $1 ORDER BY created_at DESC",
      [workspaceId]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      channel: String(r.channel),
      externalId: String(r.external_id),
      clientId: String(r.client_id),
      createdAt: new Date(String(r.created_at)).toISOString()
    }));
  }
  async recordMessageDelivery(input) {
    const id = genId("dlv");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    await this.pool.query(
      `INSERT INTO message_deliveries (id, workspace_id, channel, conversation_id, recipient, status, external_message_id, error, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        input.workspaceId,
        input.channel,
        input.conversationId,
        input.recipient,
        input.status,
        input.externalMessageId,
        input.error,
        now,
        now
      ]
    );
    return { id, ...input, createdAt: now, updatedAt: now };
  }
  async updateDeliveryStatusByExternalId(params) {
    const extId = params.externalMessageId.trim();
    if (!extId) return { updated: false, reason: "not_found" };
    let targetWs = params.workspaceId;
    if (!targetWs) {
      const owners = await this.pool.query(
        "SELECT DISTINCT workspace_id FROM message_deliveries WHERE channel = $1 AND external_message_id = $2 LIMIT 2",
        [params.channel, extId]
      );
      if (owners.rows.length === 0) return { updated: false, reason: "not_found" };
      if (owners.rows.length > 1) return { updated: false, reason: "ambiguous_workspace" };
      targetWs = owners.rows[0].workspace_id;
    }
    const res = await this.pool.query(
      `UPDATE message_deliveries
       SET status = $1, error = COALESCE($2, error), updated_at = $3
       WHERE workspace_id = $4 AND channel = $5 AND external_message_id = $6`,
      [params.status, params.error ?? null, (/* @__PURE__ */ new Date()).toISOString(), targetWs, params.channel, extId]
    );
    return Number(res.rowCount ?? 0) > 0 ? { updated: true, workspaceId: targetWs, reason: "updated" } : { updated: false, reason: "not_found" };
  }
  async listMessageDeliveries(workspaceId, limit = 50) {
    const res = await this.pool.query(
      "SELECT * FROM message_deliveries WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2",
      [workspaceId, Math.min(Math.max(limit, 1), 200)]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      channel: String(r.channel),
      conversationId: r.conversation_id ? String(r.conversation_id) : null,
      recipient: String(r.recipient),
      status: String(r.status),
      externalMessageId: r.external_message_id ? String(r.external_message_id) : null,
      error: r.error ? String(r.error) : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString()
    }));
  }
  async countUsers() {
    const res = await this.pool.query("SELECT COUNT(*)::text AS cnt FROM users");
    return Number(res.rows[0]?.cnt ?? 0);
  }
  async claimFirstOwner(input) {
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const email = input.email.trim().toLowerCase();
    const cleanName = input.name.trim().slice(0, 120);
    const id = genId("usr");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const passwordHash = hashPassword(input.password);
    const sessionToken = crypto4.randomBytes(32).toString("hex");
    const sessionHash = sha256(sessionToken);
    const sessionExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1e3).toISOString();
    return this.withTx(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(78390163)");
      const countRes = await client.query("SELECT COUNT(*)::text AS cnt FROM users");
      if (Number(countRes.rows[0]?.cnt ?? 0) > 0) {
        throw new OwnerExistsError();
      }
      const wsRes = await client.query(
        "SELECT state_json FROM workspaces WHERE id = $1",
        [wsId]
      );
      if (wsRes.rows.length === 0) {
        const seed = createSeedWorkspace();
        seed.company.name = (input.companyName || "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F").slice(0, 120);
        await client.query(
          "INSERT INTO workspaces (id, name, version, state_json, updated_at) VALUES ($1,$2,1,$3::jsonb,$4)",
          [wsId, seed.company.name, JSON.stringify(seed), now]
        );
      } else if (input.companyName?.trim()) {
        const st = parseJsonCol(wsRes.rows[0].state_json);
        st.company.name = input.companyName.trim().slice(0, 120);
        await client.query(
          "UPDATE workspaces SET name = $1, state_json = $2::jsonb, updated_at = $3 WHERE id = $4",
          [st.company.name, JSON.stringify(st), now, wsId]
        );
      }
      try {
        await client.query(
          "INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [id, email, cleanName, "owner", wsId, passwordHash, now]
        );
      } catch (err) {
        if (err instanceof Error && err.message.includes("idx_users_single_owner")) {
          throw new OwnerExistsError();
        }
        throw err;
      }
      await client.query(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1,$2,$3,$4)",
        [sessionHash, id, sessionExpires, now]
      );
      return {
        user: { id, email, name: cleanName, role: "owner", workspaceId: wsId, createdAt: now },
        token: sessionToken
      };
    });
  }
  async createUser(input) {
    const email = input.email.trim().toLowerCase();
    const id = genId("usr");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const wsId = input.workspaceId ?? DEFAULT_WORKSPACE_ID;
    await this.pool.query(
      "INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [id, email, input.name.trim().slice(0, 120), input.role, wsId, hashPassword(input.password), now]
    );
    return { id, email, name: input.name.trim(), role: input.role, workspaceId: wsId, createdAt: now };
  }
  async authenticateUser(email, password) {
    const res = await this.pool.query("SELECT * FROM users WHERE email = $1", [
      email.trim().toLowerCase()
    ]);
    const row = res.rows[0];
    if (!row || !verifyPassword(password, String(row.password_hash))) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role),
      workspaceId: String(row.workspace_id),
      createdAt: new Date(String(row.created_at)).toISOString()
    };
  }
  async createSession(userId) {
    const token = crypto4.randomBytes(32).toString("hex");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1e3).toISOString();
    await this.pool.query(
      "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES ($1,$2,$3,$4)",
      [sha256(token), userId, expires, now]
    );
    return token;
  }
  async listUsersByWorkspace(workspaceId) {
    const res = await this.pool.query(
      "SELECT id, email, name, role, workspace_id, created_at FROM users WHERE workspace_id = $1 ORDER BY created_at ASC",
      [workspaceId]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      email: String(r.email),
      name: String(r.name),
      role: String(r.role),
      workspaceId: String(r.workspace_id),
      createdAt: new Date(String(r.created_at)).toISOString()
    }));
  }
  async updateUserRole(userId, workspaceId, nextRole) {
    const res = await this.pool.query(
      "UPDATE users SET role = $1 WHERE id = $2 AND workspace_id = $3 RETURNING id, email, name, role, workspace_id, created_at",
      [nextRole, userId, workspaceId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role),
      workspaceId: String(row.workspace_id),
      createdAt: new Date(String(row.created_at)).toISOString()
    };
  }
  async createInvitation(input) {
    const inviteToken = crypto4.randomBytes(24).toString("hex");
    const tokenHash = sha256(inviteToken);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const expires = new Date(Date.now() + (input.ttlHours ?? 72) * 60 * 60 * 1e3).toISOString();
    const email = input.email.trim().toLowerCase();
    await this.pool.query(
      "INSERT INTO invitations (token_hash, workspace_id, email, role, created_by, expires_at, used_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,NULL,$7)",
      [tokenHash, input.workspaceId, email, input.role, input.createdBy, expires, now]
    );
    return {
      inviteToken,
      record: {
        tokenHash,
        workspaceId: input.workspaceId,
        email,
        role: input.role,
        createdBy: input.createdBy,
        expiresAt: expires,
        usedAt: null,
        createdAt: now
      }
    };
  }
  async listInvitations(workspaceId) {
    const res = await this.pool.query(
      "SELECT workspace_id, email, role, created_by, expires_at, used_at, created_at FROM invitations WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 50",
      [workspaceId]
    );
    return res.rows.map((r) => ({
      workspaceId: String(r.workspace_id),
      email: String(r.email),
      role: String(r.role),
      createdBy: String(r.created_by),
      expiresAt: new Date(String(r.expires_at)).toISOString(),
      usedAt: r.used_at ? new Date(String(r.used_at)).toISOString() : null,
      createdAt: new Date(String(r.created_at)).toISOString()
    }));
  }
  async acceptInvitation(params) {
    const tokenHash = sha256(params.inviteToken.trim());
    return this.withTx(async (client) => {
      const invRes = await client.query(
        "SELECT * FROM invitations WHERE token_hash = $1 FOR UPDATE",
        [tokenHash]
      );
      const inv = invRes.rows[0];
      if (!inv) throw new Error("\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.");
      if (inv.used_at) throw new Error("\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u0443\u0436\u0435 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043E.");
      if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
        throw new Error("\u0421\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0438\u0441\u0442\u0451\u043A.");
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      await client.query("UPDATE invitations SET used_at = $1 WHERE token_hash = $2", [now, tokenHash]);
      const id = genId("usr");
      const wsId = String(inv.workspace_id);
      const email = String(inv.email).toLowerCase();
      const role = String(inv.role);
      const cleanName = params.name.trim().slice(0, 120);
      await client.query(
        "INSERT INTO users (id, email, name, role, workspace_id, password_hash, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [id, email, cleanName, role, wsId, hashPassword(params.password), now]
      );
      return { id, email, name: cleanName, role, workspaceId: wsId, createdAt: now };
    });
  }
  async getUserBySessionToken(token) {
    if (!token) return null;
    const tokenHash = sha256(token);
    const res = await this.pool.query(
      `SELECT u.id, u.email, u.name, u.role, u.workspace_id, u.created_at, s.expires_at, s.revoked_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row || row.revoked_at) return null;
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      await this.pool.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
      return null;
    }
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      role: String(row.role),
      workspaceId: String(row.workspace_id),
      createdAt: new Date(String(row.created_at)).toISOString()
    };
  }
  async deleteSession(token) {
    await this.pool.query("UPDATE sessions SET revoked_at = $1 WHERE token_hash = $2", [
      (/* @__PURE__ */ new Date()).toISOString(),
      sha256(token)
    ]);
  }
  async revokeUserSessions(userId) {
    const res = await this.pool.query(
      "UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL",
      [(/* @__PURE__ */ new Date()).toISOString(), userId]
    );
    return Number(res.rowCount ?? 0);
  }
  async checkPolicy(level, workspaceId = DEFAULT_WORKSPACE_ID) {
    const ws = await this.getWorkspace(workspaceId);
    const policy = ws.state.ai.permissions;
    if (level === "sensitive" && policy.sensitive === "auto") {
      return "approval";
    }
    return policy[level] ?? "approval";
  }
};

// server/orchestrator.ts
function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`\u041F\u0440\u0435\u0432\u044B\u0448\u0435\u043D\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u044F (${Math.round(ms / 1e3)}\u0441): ${label}.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
async function runCompanyAiOrchestrator(params) {
  const modelName = params.modelName || process.env.GEMINI_MODEL || "gemini-helium";
  const maxRounds = Math.min(Math.max(params.maxRounds ?? 5, 1), 6);
  const maxToolCalls = Math.min(Math.max(params.maxToolCalls ?? 10, 1), 15);
  const timeoutMs = params.timeoutMs ?? Number(process.env.AI_TIMEOUT_MS || 75e3);
  const deadline = Date.now() + timeoutMs;
  const historyText = (params.history ?? []).slice(-6).map((h) => `${h.role === "assistant" ? "Company AI" : "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C"}: ${String(h.content ?? "").slice(0, 400)}`).join("\n");
  const relevantMemory = await params.db.retrieveRelevantMemory(params.question, params.workspaceId, 6);
  const metricsRes = await agentToolRegistry.execute({
    db: params.db,
    name: "getCompanyMetrics",
    args: {},
    workspaceId: params.workspaceId,
    actor: { type: "agent", id: `company-ai:${params.actorId}`, role: params.actorRole }
  });
  const systemInstruction = [
    "\u0422\u044B \u2014 Company AI, \u0446\u0435\u043D\u0442\u0440\u0430\u043B\u044C\u043D\u044B\u0439 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0439 \u0430\u0433\u0435\u043D\u0442 (\xAB\u041A\u0430\u0440\u0442\u0430 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438 \u2014 Business OS\xBB).",
    "\u0422\u044B \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0448\u044C \u043D\u0430\u043F\u0440\u044F\u043C\u0443\u044E \u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u043E\u0432\u0430\u043D\u043D\u043E\u0439 \u0431\u0430\u0437\u043E\u0439 \u0434\u0430\u043D\u043D\u044B\u0445 \u0442\u0435\u043A\u0443\u0449\u0435\u0439 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0447\u0435\u0440\u0435\u0437 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B (tools).",
    "\u0421\u0422\u0420\u041E\u0413\u0418\u0415 \u041F\u0420\u0410\u0412\u0418\u041B\u0410:",
    "1. \u0414\u043B\u044F \u0444\u0430\u043A\u0442\u043E\u0432 \u043E \u043A\u043B\u0438\u0435\u043D\u0442\u0430\u0445, \u0441\u0434\u0435\u043B\u043A\u0430\u0445, \u0437\u0430\u043A\u0430\u0437\u0430\u0445, \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0435, \u0444\u0438\u043D\u0430\u043D\u0441\u0430\u0445, \u0437\u0430\u0434\u0430\u0447\u0430\u0445, \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u0430\u0445 \u0438 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430\u0445 \u0432\u044B\u0437\u044B\u0432\u0430\u0439 \u043F\u043E\u0434\u0445\u043E\u0434\u044F\u0449\u0438\u0435 read-\u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B.",
    "2. \u041D\u0418\u041A\u041E\u0413\u0414\u0410 \u043D\u0435 \u0432\u044B\u0434\u0443\u043C\u044B\u0432\u0430\u0439 ID, \u0441\u0443\u043C\u043C\u044B, \u0434\u0430\u0442\u044B \u0438\u043B\u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u044B. \u0415\u0441\u043B\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 \u043D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u2014 \u043F\u0440\u044F\u043C\u043E \u0441\u043A\u0430\u0436\u0438 \u043E\u0431 \u044D\u0442\u043E\u043C.",
    "3. \u0415\u0441\u043B\u0438 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 \u0432\u0435\u0440\u043D\u0443\u043B approval_required \u2014 \u0447\u0435\u0441\u0442\u043D\u043E \u0441\u043E\u043E\u0431\u0449\u0438, \u0447\u0442\u043E \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u043F\u043E\u0441\u0442\u0430\u0432\u043B\u0435\u043D\u043E \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439 \u0438 \u0435\u0449\u0451 \u041D\u0415 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E.",
    "4. \u0415\u0441\u043B\u0438 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 \u0432\u0435\u0440\u043D\u0443\u043B denied \u0438\u043B\u0438 failed \u2014 \u0447\u0435\u0441\u0442\u043D\u043E \u0443\u043A\u0430\u0436\u0438 \u0441\u0442\u0430\u0442\u0443\u0441 \u0438 \u043F\u0440\u0438\u0447\u0438\u043D\u0443, \u043D\u0435 \u043E\u0431\u0445\u043E\u0434\u0438 \u0437\u0430\u043F\u0440\u0435\u0442.",
    "5. \u041D\u0435 \u0443\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0439, \u0447\u0442\u043E \u043F\u0438\u0441\u044C\u043C\u043E/\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E \u0432\u043E \u0432\u043D\u0435\u0448\u043D\u0438\u0439 \u043A\u0430\u043D\u0430\u043B, \u0435\u0441\u043B\u0438 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B deliveredExternally: true.",
    "6. \u041E\u0442\u0432\u0435\u0447\u0430\u0439 \u043D\u0430 \u044F\u0437\u044B\u043A\u0435 \u0432\u043E\u043F\u0440\u043E\u0441\u0430 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F (\u0440\u0443\u0441\u0441\u043A\u0438\u0439 \u0438\u043B\u0438 \u0430\u043D\u0433\u043B\u0438\u0439\u0441\u043A\u0438\u0439) \u043A\u0440\u0430\u0442\u043A\u043E, \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E, \u0441\u043E \u0441\u0441\u044B\u043B\u043A\u0430\u043C\u0438 \u043D\u0430 \u0437\u0430\u043F\u0438\u0441\u0438."
  ].join("\n");
  const basePrompt = [
    `\u0421\u0432\u043E\u0434\u043A\u0430 \u043C\u0435\u0442\u0440\u0438\u043A \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438\u0437 \u0411\u0414: ${JSON.stringify(metricsRes.result)}`,
    relevantMemory.length > 0 ? `\u0420\u0435\u043B\u0435\u0432\u0430\u043D\u0442\u043D\u044B\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u043F\u0430\u043C\u044F\u0442\u0438 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438:
${relevantMemory.map((m) => `- [${m.kind}/${m.verification}] ${m.title}: ${m.content}`).join("\n")}` : "",
    historyText ? `\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u0434\u0438\u0430\u043B\u043E\u0433\u0430:
${historyText}` : "",
    `\u0412\u043E\u043F\u0440\u043E\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F:
${params.question}`
  ].filter(Boolean).join("\n\n");
  const tools = agentToolRegistry.getGeminiFunctionDeclarations();
  const executedTools = [];
  const seenCallSignatures = /* @__PURE__ */ new Set();
  const turnInput = [
    { type: "user_input", content: [{ type: "text", text: basePrompt }] }
  ];
  let finalText = "";
  let roundsUsed = 0;
  let loopDetected = false;
  let timedOut = false;
  for (let round = 0; round < maxRounds; round++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 1e3) {
      timedOut = true;
      break;
    }
    roundsUsed += 1;
    const interaction = await withTimeout(
      params.ai.interactions.create({
        model: modelName,
        input: turnInput,
        system_instruction: systemInstruction,
        tools,
        generation_config: { thinking_level: "low" },
        store: false
      }),
      remainingMs,
      `Gemini interactions.create (round ${round + 1})`
    );
    const steps = interaction.steps ?? [];
    const functionCalls = steps.filter((s) => s.type === "function_call");
    if (functionCalls.length === 0) {
      finalText = interaction.output_text?.trim() ?? "";
      break;
    }
    turnInput.push(...steps);
    const resultSteps = [];
    for (const call of functionCalls) {
      if (executedTools.length >= maxToolCalls) {
        resultSteps.push({
          type: "function_result",
          call_id: String(call.id ?? genId("call")),
          name: String(call.name ?? ""),
          result: JSON.stringify({ error: `\u0414\u043E\u0441\u0442\u0438\u0433\u043D\u0443\u0442 \u043B\u0438\u043C\u0438\u0442 \u0432\u044B\u0437\u043E\u0432\u043E\u0432 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432 (${maxToolCalls}) \u0437\u0430 \u043E\u0434\u0438\u043D \u0437\u0430\u043F\u0440\u043E\u0441.` })
        });
        continue;
      }
      const callName = String(call.name ?? "");
      const callId = String(call.id ?? genId("call"));
      const callArgs = call.arguments && typeof call.arguments === "object" ? call.arguments : {};
      const sig = canonicalHash({ callName, callArgs });
      if (seenCallSignatures.has(sig)) {
        loopDetected = true;
        resultSteps.push({
          type: "function_result",
          call_id: callId,
          name: callName,
          result: JSON.stringify({ error: "\u041E\u0431\u043D\u0430\u0440\u0443\u0436\u0435\u043D \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0447\u043D\u044B\u0439 \u0432\u044B\u0437\u043E\u0432 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u0430 \u2014 \u0446\u0438\u043A\u043B \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D." })
        });
        continue;
      }
      seenCallSignatures.add(sig);
      const exec = await agentToolRegistry.execute({
        db: params.db,
        name: callName,
        args: callArgs,
        workspaceId: params.workspaceId,
        actor: {
          type: "agent",
          id: `company-ai:${params.actorId}`,
          role: params.actorRole
        }
      });
      const lifecycleStatus = exec.status === "approval_required" ? "approval_required" : exec.status === "denied" ? "denied" : !exec.ok ? "failed" : exec.result.deliveredExternally === true ? "delivered_externally" : "executed";
      executedTools.push({
        callId,
        name: callName,
        status: lifecycleStatus,
        summary: String(
          exec.result.summary || exec.result.message || (exec.ok ? "\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E" : exec.result.error || "\u041E\u0448\u0438\u0431\u043A\u0430")
        ),
        approvalId: exec.approval?.id ?? (typeof exec.result.approvalId === "string" ? exec.result.approvalId : void 0)
      });
      resultSteps.push({
        type: "function_result",
        call_id: callId,
        name: callName,
        result: JSON.stringify(exec.result).slice(0, 12e3)
      });
    }
    turnInput.push(...resultSteps);
    finalText = interaction.output_text?.trim() ?? "";
    if (loopDetected && finalText) break;
  }
  if (!finalText) {
    finalText = timedOut ? `\u0414\u043E\u0441\u0442\u0438\u0433\u043D\u0443\u0442 \u0442\u0430\u0439\u043C\u0430\u0443\u0442 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438 \u0437\u0430\u043F\u0440\u043E\u0441\u0430 \u043F\u043E\u0441\u043B\u0435 ${roundsUsed} \u0448\u0430\u0433\u043E\u0432. \u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432: ${executedTools.length}.` : executedTools.length > 0 ? `\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u043E\u0432: ${executedTools.length}. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0436\u0443\u0440\u043D\u0430\u043B \u0430\u0443\u0434\u0438\u0442\u0430 \u0438 \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439.` : "\u041C\u043E\u0434\u0435\u043B\u044C \u0432\u0435\u0440\u043D\u0443\u043B\u0430 \u043F\u0443\u0441\u0442\u043E\u0439 \u043E\u0442\u0432\u0435\u0442.";
  }
  return {
    model: modelName,
    answer: finalText,
    reasoning: executedTools.length > 0 ? `\u0420\u0430\u0443\u043D\u0434\u043E\u0432: ${roundsUsed}. \u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B: ${executedTools.map((t) => `${t.name} [${t.status}]`).join(", ")}.${loopDetected ? " (\u043E\u0431\u043D\u0430\u0440\u0443\u0436\u0435\u043D \u0438 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D \u043F\u043E\u0432\u0442\u043E\u0440)" : ""}${timedOut ? " (\u0434\u043E\u0441\u0442\u0438\u0433\u043D\u0443\u0442 \u0442\u0430\u0439\u043C\u0430\u0443\u0442)" : ""}` : "\u041E\u0442\u0432\u0435\u0442 \u0441\u0444\u043E\u0440\u043C\u0438\u0440\u043E\u0432\u0430\u043D \u043D\u0430 \u043E\u0441\u043D\u043E\u0432\u0435 \u043C\u0435\u0442\u0440\u0438\u043A \u0438 \u0440\u0435\u043B\u0435\u0432\u0430\u043D\u0442\u043D\u043E\u0439 \u043F\u0430\u043C\u044F\u0442\u0438 \u0442\u0435\u043A\u0443\u0449\u0435\u0439 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438 \u0438\u0437 \u0411\u0414.",
    executedTools,
    roundsUsed,
    loopDetected,
    timedOut
  };
}

// server/worker.ts
import crypto5 from "node:crypto";

// server/aiEventAnalyzer.ts
var EVENT_ANALYSIS_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    businessImpact: { type: "string" },
    priority: { type: "string", enum: ["low", "medium", "high", "critical"] },
    suggestedTool: { type: "string", enum: ["createTask", "flagBusinessRisk", "none"] },
    suggestedTitle: { type: "string" },
    suggestedReasoning: { type: "string" },
    shouldEscalate: { type: "boolean" },
    insufficientEvidence: { type: "boolean" },
    needsHumanAttention: { type: "boolean" }
  },
  required: [
    "summary",
    "businessImpact",
    "priority",
    "suggestedTool",
    "suggestedTitle",
    "suggestedReasoning",
    "shouldEscalate",
    "insufficientEvidence",
    "needsHumanAttention"
  ]
};
function stripJsonFence(text) {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}
function withTimeout2(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout (${Math.round(ms / 1e3)}s): ${label}`));
    }, ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}
async function gatherEventCrossModuleContext(db, event) {
  const ws = (await db.getWorkspace(event.workspaceId)).state;
  const evidenceUsed = [];
  const related = { moduleId: event.moduleId };
  if (event.entityId) {
    const order = ws.orders.find((o) => o.id === event.entityId);
    const deal = ws.deals.find((d) => d.id === event.entityId);
    const job = ws.productionJobs.find((j) => j.id === event.entityId);
    const client = ws.clients.find(
      (c) => c.id === event.entityId || order && c.id === order.clientId || deal && c.id === deal.clientId
    );
    const task = ws.tasks.find((t) => t.id === event.entityId);
    if (order) {
      related.order = { id: order.id, number: order.number, status: order.status, totalAmount: order.totalAmount, dueDate: order.dueDate };
      related.orderPayments = ws.transactions.filter((t) => t.orderId === order.id).map((t) => ({ id: t.id, type: t.type, status: t.status, amount: t.amount }));
      evidenceUsed.push(`order:${order.number}`);
    }
    if (deal) {
      related.deal = { id: deal.id, title: deal.title, stage: deal.stage, amount: deal.amount, updatedAt: deal.updatedAt };
      evidenceUsed.push(`deal:${deal.title}`);
    }
    if (job) {
      related.productionJob = { id: job.id, code: job.code, stage: job.stage, progress: job.progress, dueDate: job.dueDate, assigneeId: job.assigneeId };
      const assignee = ws.employees.find((e) => e.id === job.assigneeId);
      if (assignee) {
        related.assignee = { id: assignee.id, name: assignee.name, status: assignee.status, role: assignee.role };
        evidenceUsed.push(`employee:${assignee.name}(${assignee.status})`);
      }
      evidenceUsed.push(`production:${job.code}`);
    }
    if (client) {
      related.client = { id: client.id, name: client.name, status: client.status, segment: client.segment };
      evidenceUsed.push(`client:${client.name}`);
    }
    if (task) {
      related.task = { id: task.id, title: task.title, status: task.status, priority: task.priority, dueDate: task.dueDate };
      evidenceUsed.push(`task:${task.id}`);
    }
  }
  const relevantMemory = await db.retrieveRelevantMemory(`${event.title} ${event.description}`, event.workspaceId, 4);
  if (relevantMemory.length > 0) {
    related.companyMemory = relevantMemory.map((m) => ({
      kind: m.kind,
      verification: m.verification,
      title: m.title,
      content: m.content.slice(0, 300)
    }));
    evidenceUsed.push(`memory:${relevantMemory.length}`);
  }
  return { contextObj: related, evidenceUsed };
}
function shouldUseGeminiForEvent(event) {
  if (event.severity === "critical") return true;
  if (["customer_complaint", "production_delay", "payment_overdue", "kpi_deviation"].includes(event.type)) {
    return true;
  }
  return false;
}
async function analyzeEventWithAi(params) {
  const { db, event, aiClient, modelName = process.env.GEMINI_MODEL || "gemini-helium", timeoutMs = 45e3 } = params;
  const { contextObj, evidenceUsed } = await gatherEventCrossModuleContext(db, event);
  const det = classifyTextDeterministic(`${event.title} ${event.description}`);
  const deterministicFallback = (note) => {
    const isCritical = event.severity === "critical" || det.shouldEscalate;
    const hasEntityEvidence = evidenceUsed.some((e) => !e.startsWith("memory:"));
    const missingContext = !event.entityId && !hasEntityEvidence;
    return {
      engine: "deterministic",
      summary: note ? `${det.intent}. ${note}` : `\u0414\u0435\u0442\u0435\u0440\u043C\u0438\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 \u0440\u0430\u0437\u0431\u043E\u0440: ${det.intent} (\u0441\u0440\u043E\u0447\u043D\u043E\u0441\u0442\u044C: ${det.urgency}).`,
      businessImpact: isCritical ? "\u0412\u044B\u0441\u043E\u043A\u0438\u0439 \u0440\u0438\u0441\u043A \u0432\u043B\u0438\u044F\u043D\u0438\u044F \u043D\u0430 \u0441\u0440\u043E\u043A\u0438, \u0432\u044B\u0440\u0443\u0447\u043A\u0443 \u0438\u043B\u0438 \u0443\u0434\u043E\u0432\u043B\u0435\u0442\u0432\u043E\u0440\u0451\u043D\u043D\u043E\u0441\u0442\u044C \u043A\u043B\u0438\u0435\u043D\u0442\u0430." : "\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u043E\u0435 \u0441\u043E\u0431\u044B\u0442\u0438\u0435.",
      priority: event.severity === "critical" ? "critical" : det.urgency === "high" ? "high" : det.urgency === "medium" ? "medium" : "low",
      suggestedTool: isCritical ? "flagBusinessRisk" : "createTask",
      suggestedTitle: `[AI] ${event.title}`.slice(0, 180),
      suggestedReasoning: `${event.description}${det.escalationReason ? ` \u041F\u0440\u0438\u0447\u0438\u043D\u0430 \u044D\u0441\u043A\u0430\u043B\u0430\u0446\u0438\u0438: ${det.escalationReason}` : ""}`.slice(0, 1200),
      shouldEscalate: isCritical,
      insufficientEvidence: missingContext,
      needsHumanAttention: isCritical || missingContext,
      evidenceUsed
    };
  };
  if (params.forceDeterministic || !aiClient || !shouldUseGeminiForEvent(event)) {
    return deterministicFallback();
  }
  try {
    const interaction = await withTimeout2(
      aiClient.interactions.create({
        model: modelName,
        input: JSON.stringify({
          event: {
            type: event.type,
            severity: event.severity,
            title: event.title,
            description: event.description,
            moduleId: event.moduleId,
            entityId: event.entityId
          },
          crossModuleContext: contextObj,
          deterministicHint: det
        }).slice(0, 18e3),
        system_instruction: [
          "\u0422\u044B \u2014 \u0430\u043D\u0430\u043B\u0438\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u0441\u043B\u043E\u0439 Company AI Operating System.",
          "\u041E\u0446\u0435\u043D\u0438 \u0431\u0438\u0437\u043D\u0435\u0441-\u0441\u043E\u0431\u044B\u0442\u0438\u0435 \u0441\u0442\u0440\u043E\u0433\u043E \u043D\u0430 \u043E\u0441\u043D\u043E\u0432\u0435 \u043F\u0435\u0440\u0435\u0434\u0430\u043D\u043D\u043E\u0433\u043E crossModuleContext \u0438 companyMemory.",
          "\u0415\u0441\u043B\u0438 \u0434\u0430\u043D\u043D\u044B\u0445 \u043D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u0434\u043B\u044F \u0443\u0432\u0435\u0440\u0435\u043D\u043D\u043E\u0433\u043E \u0432\u044B\u0432\u043E\u0434\u0430, \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u0438 insufficientEvidence: true \u0438 needsHumanAttention: true.",
          "\u041D\u0435 \u0432\u044B\u0434\u0443\u043C\u044B\u0432\u0430\u0439 ID, \u0441\u0443\u043C\u043C\u044B \u0438\u043B\u0438 \u0441\u0440\u043E\u043A\u0438. \u041E\u0442\u0432\u0435\u0447\u0430\u0439 \u0441\u0442\u0440\u043E\u0433\u043E \u0432 \u0444\u043E\u0440\u043C\u0430\u0442\u0435 JSON \u043F\u043E \u0441\u0445\u0435\u043C\u0435 \u043D\u0430 \u0440\u0443\u0441\u0441\u043A\u043E\u043C \u044F\u0437\u044B\u043A\u0435."
        ].join("\n"),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: EVENT_ANALYSIS_SCHEMA
        },
        generation_config: { thinking_level: "low" },
        store: false
      }),
      timeoutMs,
      `EventAnalyzer(${event.type})`
    );
    const raw = interaction.output_text?.trim();
    if (!raw) {
      return deterministicFallback("\u041C\u043E\u0434\u0435\u043B\u044C \u0432\u0435\u0440\u043D\u0443\u043B\u0430 \u043F\u0443\u0441\u0442\u043E\u0439 \u043E\u0442\u0432\u0435\u0442 \u2014 \u043F\u0440\u0438\u043C\u0435\u043D\u0435\u043D\u043E \u0434\u0435\u0442\u0435\u0440\u043C\u0438\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u043F\u0440\u0430\u0432\u0438\u043B\u043E.");
    }
    const parsed = JSON.parse(stripJsonFence(raw));
    return {
      engine: "gemini",
      model: modelName,
      summary: String(parsed.summary || det.intent).slice(0, 800),
      businessImpact: String(parsed.businessImpact || "").slice(0, 800),
      priority: ["low", "medium", "high", "critical"].includes(String(parsed.priority)) ? parsed.priority : event.severity === "critical" ? "critical" : "medium",
      suggestedTool: ["createTask", "flagBusinessRisk", "none"].includes(String(parsed.suggestedTool)) ? parsed.suggestedTool : det.shouldEscalate ? "flagBusinessRisk" : "createTask",
      suggestedTitle: String(parsed.suggestedTitle || `[AI] ${event.title}`).slice(0, 180),
      suggestedReasoning: String(parsed.suggestedReasoning || event.description).slice(0, 1200),
      shouldEscalate: Boolean(parsed.shouldEscalate || det.shouldEscalate || event.severity === "critical"),
      insufficientEvidence: Boolean(parsed.insufficientEvidence),
      needsHumanAttention: Boolean(parsed.needsHumanAttention || parsed.insufficientEvidence || det.shouldEscalate || event.severity === "critical"),
      evidenceUsed
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "\u0421\u0431\u043E\u0439 Gemini API";
    return deterministicFallback(`AI-\u0430\u043D\u0430\u043B\u0438\u0437\u0430\u0442\u043E\u0440 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D (${errMsg.slice(0, 120)}) \u2014 \u043F\u0440\u0438\u043C\u0435\u043D\u0435\u043D\u043E \u0434\u0435\u0442\u0435\u0440\u043C\u0438\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u0435 \u043F\u0440\u0430\u0432\u0438\u043B\u043E.`);
  }
}

// src/utils/formatters.ts
function formatCompactCurrency(value) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "\u2212" : "";
  if (abs >= 1e6) {
    const millions = abs / 1e6;
    return `${sign}${millions.toFixed(millions >= 10 ? 1 : 2).replace(".", ",")} \u043C\u043B\u043D \u20BD`;
  }
  if (abs >= 1e3) {
    return `${sign}${Math.round(abs / 1e3)} \u0442\u044B\u0441 \u20BD`;
  }
  return `${sign}${Math.round(abs)} \u20BD`;
}

// src/utils/moduleMeta.ts
import {
  BadgeCheck,
  BarChart3,
  Boxes,
  Building2,
  CheckSquare,
  Compass,
  Cpu,
  Factory,
  FileText,
  Globe,
  Headphones,
  Layers,
  Megaphone,
  Package,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
  Wallet
} from "lucide-react";

// src/utils/calculations.ts
function calculateFinanceSummary(state) {
  let completedIncome = 0;
  let completedExpense = 0;
  let plannedIncome = 0;
  let plannedExpense = 0;
  for (const tx of state.transactions) {
    if (tx.status === "completed") {
      if (tx.type === "income") completedIncome += tx.amount;
      else completedExpense += tx.amount;
    } else {
      if (tx.type === "income") plannedIncome += tx.amount;
      else plannedExpense += tx.amount;
    }
  }
  const netProfit = completedIncome - completedExpense;
  const marginPercent = completedIncome > 0 ? netProfit / completedIncome * 100 : 0;
  return {
    completedIncome,
    completedExpense,
    netProfit,
    marginPercent,
    plannedIncome,
    plannedExpense
  };
}

// src/services/agentContextService.ts
function daysSince(isoOrDate, referenceMs) {
  const t = new Date(isoOrDate).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.floor((referenceMs - t) / (1e3 * 60 * 60 * 24));
}
function daysUntil(isoOrDate, referenceMs) {
  const t = new Date(isoOrDate).getTime();
  if (Number.isNaN(t)) return 999;
  return Math.ceil((t - referenceMs) / (1e3 * 60 * 60 * 24));
}
function detectCompanyAlerts(state, referenceDateIso) {
  const refMs = referenceDateIso ? new Date(referenceDateIso).getTime() : Date.now();
  const alerts = [];
  for (const task of state.tasks) {
    if (task.status === "done") continue;
    const dueIn = daysUntil(task.dueDate, refMs);
    if (dueIn < 0 || task.moduleId === "production" && task.priority === "high") {
      const order = task.relatedOrderId ? state.orders.find((o) => o.id === task.relatedOrderId) : void 0;
      const assignee = state.employees.find((e) => e.id === task.assigneeId);
      alerts.push({
        id: `al-tsk-${task.id}`,
        severity: dueIn < 0 ? "critical" : "warning",
        category: task.moduleId === "production" ? "production" : "tasks",
        title: dueIn < 0 ? `\u041F\u0440\u043E\u0441\u0440\u043E\u0447\u0435\u043D\u0430 \u0437\u0430\u0434\u0430\u0447\u0430: ${task.title}` : `\u041A\u0440\u0438\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u0439 \u0431\u043B\u043E\u043A\u0435\u0440 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430: ${task.title}`,
        detail: `${assignee ? assignee.name : "\u0418\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D"} \xB7 \u0441\u0440\u043E\u043A ${task.dueDate}${order ? ` \xB7 \u0437\u0430\u043A\u0430\u0437 ${order.number}` : ""}.`,
        recommendation: dueIn < 0 ? "\u041F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0441\u0442\u0430\u0442\u0443\u0441 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F \u0438\u043B\u0438 \u043F\u0435\u0440\u0435\u043D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0437\u0430\u0434\u0430\u0447\u0443." : "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0433\u043E\u0442\u043E\u0432\u043D\u043E\u0441\u0442\u044C \u044D\u0442\u0430\u043F\u0430 \u043F\u0435\u0440\u0435\u0434 \u043F\u0435\u0440\u0435\u0434\u0430\u0447\u0435\u0439 \u0432 \u043F\u043E\u043A\u0440\u0430\u0441\u043A\u0443/\u041E\u0422\u041A.",
        moduleId: "tasks",
        entityId: task.id,
        relatedSummary: order ? `${order.number} (${formatCompactCurrency(order.totalAmount)})` : void 0
      });
    }
  }
  for (const job of state.productionJobs) {
    if (job.stage === "done") continue;
    const dueIn = daysUntil(job.dueDate, refMs);
    const assignee = state.employees.find((e) => e.id === job.assigneeId);
    const order = state.orders.find((o) => o.id === job.orderId);
    const client = order ? state.clients.find((c) => c.id === order.clientId) : void 0;
    if (assignee?.status === "vacation") {
      alerts.push({
        id: `al-job-vac-${job.id}`,
        severity: "critical",
        category: "production",
        title: `\u041E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u0432 \u043E\u0442\u043F\u0443\u0441\u043A\u0435: ${job.code}`,
        detail: `${assignee.name} \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D \u0437\u0430 \u0437\u0430\u0434\u0430\u043D\u0438\u0435\u043C \xAB${job.title}\xBB (${job.progress}%). \u0421\u0440\u043E\u043A: ${job.dueDate}.`,
        recommendation: "\u041D\u0430\u0437\u043D\u0430\u0447\u0438\u0442\u044C \u0434\u0443\u0431\u043B\u0451\u0440\u0430 \u0434\u043B\u044F \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0438\u044F \u044D\u0442\u0430\u043F\u0430 \u041E\u0422\u041A \u0438 \u043D\u0435\u0434\u043E\u043F\u0443\u0449\u0435\u043D\u0438\u044F \u0437\u0430\u0434\u0435\u0440\u0436\u043A\u0438 \u043E\u0442\u0433\u0440\u0443\u0437\u043A\u0438.",
        moduleId: "production",
        entityId: job.id,
        relatedSummary: `${order?.number ?? "\u2014"}${client ? ` \xB7 ${client.name}` : ""}`
      });
    } else if (dueIn <= 10 && job.progress < 70) {
      alerts.push({
        id: `al-job-due-${job.id}`,
        severity: dueIn < 0 ? "critical" : "warning",
        category: "production",
        title: `\u0420\u0438\u0441\u043A \u0441\u0440\u043E\u043A\u0430 \u043F\u0440\u043E\u0438\u0437\u0432\u043E\u0434\u0441\u0442\u0432\u0430: ${job.code}`,
        detail: `\u0413\u043E\u0442\u043E\u0432\u043D\u043E\u0441\u0442\u044C ${job.progress}% \u043F\u0440\u0438 \u0441\u0440\u043E\u043A\u0435 ${job.dueDate} (${dueIn < 0 ? `\u043F\u0440\u043E\u0441\u0440\u043E\u0447\u043A\u0430 ${Math.abs(dueIn)} \u0434\u043D.` : `\u043E\u0441\u0442\u0430\u043B\u043E\u0441\u044C ${dueIn} \u0434\u043D.`}).`,
        recommendation: "\u0421\u0432\u0435\u0440\u0438\u0442\u044C \u043E\u0431\u0435\u0441\u043F\u0435\u0447\u0435\u043D\u043D\u043E\u0441\u0442\u044C \u043C\u0430\u0442\u0435\u0440\u0438\u0430\u043B\u0430\u043C\u0438 \u0438 \u0443\u0441\u0438\u043B\u0438\u0442\u044C \u0441\u043C\u0435\u043D\u0443.",
        moduleId: "production",
        entityId: job.id,
        relatedSummary: `${order?.number ?? "\u2014"}${client ? ` \xB7 ${client.name}` : ""}`
      });
    }
  }
  for (const conv of state.ai.conversations) {
    const lastInbound = [...conv.messages].reverse().find((m) => m.direction === "inbound");
    const hasApprovedReply = conv.messages.some((m) => m.direction === "outbound_local");
    if (lastInbound && !hasApprovedReply && conv.status !== "resolved") {
      const client = state.clients.find((c) => c.id === conv.clientId);
      const isDraftReady = conv.messages.some((m) => m.direction === "outbound_draft");
      alerts.push({
        id: `al-conv-${conv.id}`,
        severity: conv.status === "escalated" ? "critical" : isDraftReady ? "info" : "warning",
        category: "comms",
        title: isDraftReady ? `\u0427\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u0436\u0434\u0451\u0442 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F: ${client?.name ?? conv.subject}` : `\u041D\u0435\u043E\u0442\u0432\u0435\u0447\u0435\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435: ${client?.name ?? conv.subject}`,
        detail: `\u041A\u0430\u043D\u0430\u043B: ${conv.channel.toUpperCase()} \xB7 \xAB${lastInbound.text.slice(0, 90)}${lastInbound.text.length > 90 ? "\u2026" : ""}\xBB`,
        recommendation: isDraftReady ? "\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0438 \u0443\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043B\u0435\u043D\u043D\u044B\u0439 \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439." : "\u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u0434\u0438\u0430\u043B\u043E\u0433 \u0432 AI-\u0446\u0435\u043D\u0442\u0440\u0435 \u0438 \u0441\u0444\u043E\u0440\u043C\u0438\u0440\u0443\u0439\u0442\u0435 \u043A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u043D\u044B\u0439 \u043E\u0442\u0432\u0435\u0442.",
        moduleId: "clients",
        entityId: conv.clientId
      });
    }
  }
  for (const deal of state.deals) {
    if (deal.stage === "won" || deal.stage === "lost") continue;
    const idleDays = daysSince(deal.updatedAt, refMs);
    if (idleDays >= 5) {
      const client = state.clients.find((c) => c.id === deal.clientId);
      const owner = state.employees.find((e) => e.id === deal.ownerId);
      alerts.push({
        id: `al-deal-${deal.id}`,
        severity: deal.amount >= 15e5 ? "warning" : "info",
        category: "sales",
        title: `\u0421\u0434\u0435\u043B\u043A\u0430 \u0431\u0435\u0437 \u0434\u0432\u0438\u0436\u0435\u043D\u0438\u044F (${idleDays} \u0434\u043D.): ${deal.title}`,
        detail: `${client?.name ?? "\u041A\u043B\u0438\u0435\u043D\u0442"} \xB7 ${formatCompactCurrency(deal.amount)} \xB7 ${owner?.name ?? "\u0411\u0435\u0437 \u043E\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043D\u043D\u043E\u0433\u043E"}.`,
        recommendation: "\u0417\u0430\u043F\u043B\u0430\u043D\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0430\u043A\u0442 \u0438 \u0443\u0442\u043E\u0447\u043D\u0438\u0442\u044C \u0434\u0430\u0442\u0443 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0433\u043E \u0448\u0430\u0433\u0430.",
        moduleId: "sales",
        entityId: deal.id
      });
    }
  }
  for (const tx of state.transactions) {
    if (tx.status !== "planned" || tx.type !== "income") continue;
    const dueIn = daysUntil(tx.date, refMs);
    if (dueIn <= 7) {
      const order = tx.orderId ? state.orders.find((o) => o.id === tx.orderId) : void 0;
      alerts.push({
        id: `al-tx-${tx.id}`,
        severity: dueIn < 0 ? "critical" : "warning",
        category: "finance",
        title: dueIn < 0 ? `\u041F\u0440\u043E\u0441\u0440\u043E\u0447\u0435\u043D\u043E \u043F\u043E\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u0435: ${formatCompactCurrency(tx.amount)}` : `\u041E\u0436\u0438\u0434\u0430\u0435\u043C\u044B\u0439 \u043F\u043B\u0430\u0442\u0451\u0436 \u0434\u043E ${tx.date}: ${formatCompactCurrency(tx.amount)}`,
        detail: `${tx.description}${order ? ` \xB7 \u0437\u0430\u043A\u0430\u0437 ${order.number}` : ""}.`,
        recommendation: "\u041F\u0440\u043E\u0432\u0435\u0440\u0438\u0442\u044C \u0441\u0442\u0430\u0442\u0443\u0441 \u043E\u043F\u043B\u0430\u0442\u044B \u0443 \u043A\u043B\u0438\u0435\u043D\u0442\u0430 \u0438 \u043D\u0435 \u0437\u0430\u043A\u0443\u043F\u0430\u0442\u044C \u0441\u044B\u0440\u044C\u0451 \u0434\u043E \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u044F \u0430\u0432\u0430\u043D\u0441\u0430.",
        moduleId: "finance",
        entityId: tx.id
      });
    }
  }
  const fin = calculateFinanceSummary(state);
  if (fin.netProfit < 0) {
    alerts.unshift({
      id: "al-kpi-loss",
      severity: "critical",
      category: "kpi",
      title: `\u041E\u0442\u0440\u0438\u0446\u0430\u0442\u0435\u043B\u044C\u043D\u0430\u044F \u0447\u0438\u0441\u0442\u0430\u044F \u043F\u0440\u0438\u0431\u044B\u043B\u044C: ${formatCompactCurrency(fin.netProfit)}`,
      detail: `\u0420\u0430\u0441\u0445\u043E\u0434\u044B \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u044E\u0442 \u043F\u0440\u043E\u0432\u0435\u0434\u0451\u043D\u043D\u0443\u044E \u0432\u044B\u0440\u0443\u0447\u043A\u0443 (${formatCompactCurrency(fin.completedExpense)} vs ${formatCompactCurrency(fin.completedIncome)}).`,
      recommendation: "\u041F\u0440\u043E\u0432\u0435\u0441\u0442\u0438 \u0441\u0440\u043E\u0447\u043D\u044B\u0439 \u0440\u0430\u0437\u0431\u043E\u0440 \u0441\u0435\u0431\u0435\u0441\u0442\u043E\u0438\u043C\u043E\u0441\u0442\u0438 \u0438 \u043F\u043B\u0430\u043D\u043E\u0432\u044B\u0445 \u0441\u043F\u0438\u0441\u0430\u043D\u0438\u0439 \u0432 \u043C\u043E\u0434\u0443\u043B\u0435 \xAB\u0424\u0438\u043D\u0430\u043D\u0441\u044B\xBB.",
      moduleId: "finance"
    });
  }
  return alerts;
}

// server/worker.ts
async function getGcpAccessToken(fetchFn = fetch) {
  const staticToken = process.env.GOOGLE_ACCESS_TOKEN?.trim();
  if (staticToken) return staticToken;
  try {
    const res = await fetchFn(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      {
        headers: { "Metadata-Flavor": "Google" },
        signal: AbortSignal.timeout(1500)
      }
    );
    if (!res.ok) return null;
    const json = await res.json();
    return json.access_token?.trim() || null;
  } catch {
    return null;
  }
}
function signWorkerPushPayload(rawBody, secret) {
  return "sha256=" + crypto5.createHmac("sha256", secret).update(rawBody).digest("hex");
}
function verifyWorkerPushSignature(rawBody, signatureHeader) {
  const secret = process.env.WORKER_PUSH_SECRET?.trim();
  if (!secret) {
    return { valid: false, reason: "WORKER_PUSH_SECRET \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435." };
  }
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return { valid: false, reason: "\u041E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u0438\u043B\u0438 \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u0435\u043D \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A X-Worker-Push-Signature." };
  }
  const expected = signWorkerPushPayload(rawBody, secret);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signatureHeader.trim(), "utf8");
  if (a.length !== b.length || !crypto5.timingSafeEqual(a, b)) {
    return { valid: false, reason: "\u041F\u043E\u0434\u043F\u0438\u0441\u044C worker push-\u0437\u0430\u043F\u0440\u043E\u0441\u0430 \u043D\u0435\u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0442\u0435\u043B\u044C\u043D\u0430." };
  }
  return { valid: true };
}
var LocalDatabaseQueue = class {
  constructor(db) {
    this.mode = "local_in_process_worker";
    this.db = db;
  }
  async enqueue(task) {
    return { enqueued: true, remoteTaskId: task.eventId };
  }
  async verifyConnection() {
    const health = await this.db.checkHealth();
    return {
      mode: this.mode,
      durableExternalQueue: false,
      providerLabel: `\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u0430\u044F lease-\u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u0430 (${this.db.providerName})`,
      state: health.ok ? "connected" : "error",
      reachable: health.ok,
      details: health.ok ? "\u0411\u0414-\u043E\u0447\u0435\u0440\u0435\u0434\u044C \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0438 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442\u0441\u044F \u0441 lease-\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430\u043C\u0438." : health.error || "\u0411\u0414-\u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430.",
      warning: "\u0412\u043D\u0435\u0448\u043D\u044F\u044F \u043E\u0447\u0435\u0440\u0435\u0434\u044C (Cloud Tasks / Pub/Sub) \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0430. \u0421\u043E\u0431\u044B\u0442\u0438\u044F \u0438\u0441\u043F\u043E\u043B\u043D\u044F\u044E\u0442\u0441\u044F \u0432\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u043C \u0432\u043E\u0440\u043A\u0435\u0440\u043E\u043C \u0447\u0435\u0440\u0435\u0437 \u0442\u0430\u0431\u043B\u0438\u0446\u0443 events."
    };
  }
};
var GoogleCloudTasksQueue = class {
  constructor(options) {
    this.mode = "cloud_tasks";
    this.queueResource = options.queueResource.trim();
    this.targetBaseUrl = (options.targetBaseUrl ?? process.env.APP_URL ?? "").replace(/\/+$/, "");
    this.pushSecret = options.pushSecret ?? process.env.WORKER_PUSH_SECRET?.trim() ?? "";
    this.fetchFn = options.fetchFn ?? fetch;
    this.tokenProvider = options.tokenProvider ?? (() => getGcpAccessToken(this.fetchFn));
  }
  async enqueue(task) {
    if (!this.targetBaseUrl) {
      throw new Error("APP_URL \u043D\u0435 \u0437\u0430\u0434\u0430\u043D \u0434\u043B\u044F \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438 \u0437\u0430\u0434\u0430\u0447 Cloud Tasks.");
    }
    const token = await this.tokenProvider();
    if (!token) {
      throw new Error("\u041E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 OAuth-\u0442\u043E\u043A\u0435\u043D GCP \u0434\u043B\u044F \u0432\u044B\u0437\u043E\u0432\u0430 Cloud Tasks API.");
    }
    const payloadStr = JSON.stringify(task);
    const headers = { "Content-Type": "application/json" };
    if (this.pushSecret) {
      headers["X-Worker-Push-Signature"] = signWorkerPushPayload(payloadStr, this.pushSecret);
    }
    const res = await this.fetchFn(`https://cloudtasks.googleapis.com/v2/${this.queueResource}/tasks`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        task: {
          httpRequest: {
            httpMethod: "POST",
            url: `${this.targetBaseUrl}/api/worker/push`,
            headers,
            body: Buffer.from(payloadStr, "utf8").toString("base64")
          }
        }
      }),
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Cloud Tasks API error ${res.status}: ${txt.slice(0, 200)}`);
    }
    const json = await res.json();
    return { enqueued: true, remoteTaskId: json.name };
  }
  async verifyConnection() {
    if (!/^projects\/[^/]+\/locations\/[^/]+\/queues\/[^/]+$/.test(this.queueResource)) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: "error",
        reachable: false,
        details: "\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 CLOUD_TASKS_QUEUE (\u043E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F projects/<p>/locations/<l>/queues/<q>).",
        warning: "\u0418\u0441\u043F\u0440\u0430\u0432\u044C\u0442\u0435 \u0444\u043E\u0440\u043C\u0430\u0442 CLOUD_TASKS_QUEUE."
      };
    }
    const token = await this.tokenProvider();
    if (!token) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: "configured",
        reachable: false,
        details: "CLOUD_TASKS_QUEUE \u0437\u0430\u0434\u0430\u043D, \u043D\u043E GCP OAuth/Metadata \u0442\u043E\u043A\u0435\u043D \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0432 \u0442\u0435\u043A\u0443\u0449\u0435\u043C \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u0438.",
        warning: "\u0412\u043D\u0435\u0448\u043D\u044F\u044F \u043E\u0447\u0435\u0440\u0435\u0434\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u0430 \u0432 env, \u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0438\u0436\u0438\u043C\u0430 \u0431\u0435\u0437 GCP credentials."
      };
    }
    try {
      const res = await this.fetchFn(`https://cloudtasks.googleapis.com/v2/${this.queueResource}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4e3)
      });
      if (!res.ok) {
        return {
          mode: this.mode,
          durableExternalQueue: false,
          providerLabel: `Cloud Tasks (${this.queueResource})`,
          state: "error",
          reachable: false,
          details: `Cloud Tasks API \u0432\u0435\u0440\u043D\u0443\u043B HTTP ${res.status}.`
        };
      }
      return {
        mode: this.mode,
        durableExternalQueue: true,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: "connected",
        reachable: true,
        details: "\u041E\u0447\u0435\u0440\u0435\u0434\u044C Cloud Tasks \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0430 \u0440\u0435\u0430\u043B\u044C\u043D\u044B\u043C \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u043C API."
      };
    } catch (err) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Cloud Tasks (${this.queueResource})`,
        state: "error",
        reachable: false,
        details: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F \u043A Cloud Tasks."
      };
    }
  }
};
var GooglePubSubQueue = class {
  constructor(options) {
    this.mode = "pubsub";
    this.topicResource = options.topicResource.trim();
    this.fetchFn = options.fetchFn ?? fetch;
    this.tokenProvider = options.tokenProvider ?? (() => getGcpAccessToken(this.fetchFn));
  }
  async enqueue(task) {
    const token = await this.tokenProvider();
    if (!token) {
      throw new Error("\u041E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 OAuth-\u0442\u043E\u043A\u0435\u043D GCP \u0434\u043B\u044F \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 \u0432 Pub/Sub.");
    }
    const res = await this.fetchFn(`https://pubsub.googleapis.com/v1/${this.topicResource}:publish`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        messages: [
          {
            data: Buffer.from(JSON.stringify(task), "utf8").toString("base64"),
            attributes: { workspaceId: task.workspaceId, eventId: task.eventId }
          }
        ]
      }),
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Pub/Sub publish error ${res.status}: ${txt.slice(0, 200)}`);
    }
    const json = await res.json();
    return { enqueued: true, remoteTaskId: json.messageIds?.[0] };
  }
  async verifyConnection() {
    if (!/^projects\/[^/]+\/topics\/[^/]+$/.test(this.topicResource)) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: "error",
        reachable: false,
        details: "\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 PUBSUB_TOPIC (\u043E\u0436\u0438\u0434\u0430\u0435\u0442\u0441\u044F projects/<p>/topics/<t>)."
      };
    }
    const token = await this.tokenProvider();
    if (!token) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: "configured",
        reachable: false,
        details: "PUBSUB_TOPIC \u0437\u0430\u0434\u0430\u043D, \u043D\u043E GCP OAuth/Metadata \u0442\u043E\u043A\u0435\u043D \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0432 \u0442\u0435\u043A\u0443\u0449\u0435\u043C \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u0438.",
        warning: "\u0422\u043E\u043F\u0438\u043A Pub/Sub \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u0432 env, \u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0438\u0436\u0438\u043C \u0431\u0435\u0437 GCP credentials."
      };
    }
    try {
      const res = await this.fetchFn(`https://pubsub.googleapis.com/v1/${this.topicResource}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4e3)
      });
      if (!res.ok) {
        return {
          mode: this.mode,
          durableExternalQueue: false,
          providerLabel: `Pub/Sub (${this.topicResource})`,
          state: "error",
          reachable: false,
          details: `Pub/Sub API \u0432\u0435\u0440\u043D\u0443\u043B HTTP ${res.status}.`
        };
      }
      return {
        mode: this.mode,
        durableExternalQueue: true,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: "connected",
        reachable: true,
        details: "\u0422\u043E\u043F\u0438\u043A Pub/Sub \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D \u0440\u0435\u0430\u043B\u044C\u043D\u044B\u043C \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u043C API."
      };
    } catch (err) {
      return {
        mode: this.mode,
        durableExternalQueue: false,
        providerLabel: `Pub/Sub (${this.topicResource})`,
        state: "error",
        reachable: false,
        details: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F \u043A Pub/Sub."
      };
    }
  }
};
function createExecutionQueue(db) {
  const cloudTasks = process.env.CLOUD_TASKS_QUEUE?.trim();
  if (cloudTasks) {
    return new GoogleCloudTasksQueue({ queueResource: cloudTasks });
  }
  const pubsubTopic = process.env.PUBSUB_TOPIC?.trim();
  if (pubsubTopic) {
    return new GooglePubSubQueue({ topicResource: pubsubTopic });
  }
  return new LocalDatabaseQueue(db);
}
function getExecutionEngineStatus() {
  const cloudTasks = process.env.CLOUD_TASKS_QUEUE?.trim();
  const pubsubTopic = process.env.PUBSUB_TOPIC?.trim();
  if (cloudTasks || pubsubTopic) {
    return {
      mode: "external_queue_configured",
      durableExternalQueue: false,
      // Reachability is only proven via verifyExecutionQueueConnection()
      providerLabel: cloudTasks ? `Cloud Tasks (${cloudTasks})` : `Pub/Sub (${pubsubTopic})`,
      warning: "\u041D\u0430\u043B\u0438\u0447\u0438\u0435 \u043F\u0435\u0440\u0435\u043C\u0435\u043D\u043D\u043E\u0439 \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u044F \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E\u0441\u0442\u044C \u043E\u0447\u0435\u0440\u0435\u0434\u0438 \u0431\u0435\u0437 live-\u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0438."
    };
  }
  return {
    mode: "local_in_process_worker",
    durableExternalQueue: false,
    providerLabel: "\u0412\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0439 \u0444\u043E\u043D\u043E\u0432\u044B\u0439 \u0432\u043E\u0440\u043A\u0435\u0440 \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u0430 (DB lease queue)",
    warning: "\u0412\u043D\u0435\u0448\u043D\u044F\u044F \u043E\u0447\u0435\u0440\u0435\u0434\u044C (Cloud Tasks / Pub/Sub) \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u0430. \u0414\u043B\u044F multi-instance production \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0440\u0430\u0441\u043F\u0440\u0435\u0434\u0435\u043B\u0451\u043D\u043D\u0443\u044E \u043E\u0447\u0435\u0440\u0435\u0434\u044C."
  };
}
var EventWorker = class {
  constructor(db, options) {
    this.pollTimer = null;
    this.scanTimer = null;
    this.isTicking = false;
    this.lastTickAt = null;
    this.lastScanAt = null;
    this.processedThisBoot = 0;
    this.failedThisBoot = 0;
    this.db = db;
    this.workerId = options?.workerId ?? `worker-${crypto5.randomBytes(4).toString("hex")}`;
    this.pollIntervalMs = options?.pollIntervalMs ?? Number(process.env.EVENT_WORKER_INTERVAL_MS || 8e3);
    this.scanIntervalMs = options?.scanIntervalMs ?? Number(process.env.SCHEDULED_SCAN_INTERVAL_MS || 3e5);
    this.leaseDurationMs = options?.leaseDurationMs ?? 12e4;
    this.aiClientProvider = options?.aiClientProvider ?? (() => null);
    this.queue = options?.executionQueue ?? createExecutionQueue(db);
  }
  getExecutionQueue() {
    return this.queue;
  }
  async dispatchQueuedEvent(event) {
    return this.queue.enqueue({
      eventId: event.id,
      workspaceId: event.workspaceId,
      eventType: event.type,
      idempotencyKey: event.idempotencyKey
    });
  }
  start() {
    if (this.pollTimer) return;
    void this.recoverOnBoot();
    this.pollTimer = setInterval(() => {
      void this.tick();
    }, this.pollIntervalMs);
    this.scanTimer = setInterval(() => {
      void this.runScheduledScanAll();
    }, this.scanIntervalMs);
  }
  async recoverOnBoot() {
    try {
      const recoveredEvents = await this.db.recoverStuckEvents();
      const staleApprovalCutoff = new Date(Date.now() - 5 * 6e4).toISOString();
      const recoveredApprovals = await this.db.recoverStuckExecutingApprovals(staleApprovalCutoff);
      if (recoveredEvents > 0 || recoveredApprovals > 0) {
        await this.db.appendAudit({
          workspaceId: DEFAULT_WORKSPACE_ID,
          actorType: "worker",
          actorId: this.workerId,
          initiatingEvent: "server_restart_recovery",
          targetModule: "company",
          targetEntityId: null,
          operation: "recover_stuck_state",
          permissionLevel: "system",
          permissionDecision: "auto",
          approvalId: null,
          payloadHash: null,
          status: "ok",
          resultSummary: `\u041F\u043E\u0441\u043B\u0435 \u043F\u0435\u0440\u0435\u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u043E \u0441\u043E\u0431\u044B\u0442\u0438\u0439: ${recoveredEvents}; \u043F\u0435\u0440\u0435\u0432\u0435\u0434\u0435\u043D\u043E \u0432 \u0440\u0443\u0447\u043D\u043E\u0435 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435 \u0437\u0430\u0441\u0442\u0440\u044F\u0432\u0448\u0438\u0445 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439: ${recoveredApprovals}.`,
          errorMessage: null
        });
      }
    } catch {
    }
  }
  stop() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
  }
  getStatus() {
    return {
      running: Boolean(this.pollTimer),
      workerId: this.workerId,
      pollIntervalMs: this.pollIntervalMs,
      scanIntervalMs: this.scanIntervalMs,
      leaseDurationMs: this.leaseDurationMs,
      lastTickAt: this.lastTickAt,
      lastScanAt: this.lastScanAt,
      processedThisBoot: this.processedThisBoot,
      failedThisBoot: this.failedThisBoot
    };
  }
  async runScheduledScan(workspaceId = DEFAULT_WORKSPACE_ID, referenceDateIso) {
    const snap = await this.db.getWorkspace(workspaceId);
    const alerts = detectCompanyAlerts(snap.state, referenceDateIso);
    const dayKey = (referenceDateIso ?? (/* @__PURE__ */ new Date()).toISOString()).slice(0, 10);
    let enqueued = 0;
    let deduplicated = 0;
    for (const alert of alerts) {
      const type = alert.category === "production" ? "production_delay" : alert.category === "sales" ? "deal_inactivity" : alert.category === "finance" ? "payment_overdue" : alert.category === "tasks" ? "task_overdue" : alert.category === "kpi" ? "kpi_deviation" : "new_message";
      const res = await this.db.enqueueEvent({
        workspaceId,
        idempotencyKey: `scan:${workspaceId}:${dayKey}:${type}:${alert.entityId ?? alert.id}`,
        type,
        severity: alert.severity,
        title: alert.title,
        description: `${alert.detail} \u0420\u0435\u043A\u043E\u043C\u0435\u043D\u0434\u0430\u0446\u0438\u044F: ${alert.recommendation}`,
        moduleId: alert.moduleId,
        entityId: alert.entityId ?? null,
        responsibleEmployeeId: snap.state.employees.find((e) => e.status === "active")?.id ?? null,
        payload: { source: "scheduled_scan", recommendation: alert.recommendation }
      });
      if (res.deduplicated) deduplicated += 1;
      else enqueued += 1;
    }
    this.lastScanAt = (/* @__PURE__ */ new Date()).toISOString();
    return { enqueued, deduplicated };
  }
  async runScheduledScanAll(referenceDateIso) {
    const workspaceIds = await this.db.listActiveWorkspaceIds();
    let enqueued = 0;
    let deduplicated = 0;
    const errors = [];
    for (const wsId of workspaceIds) {
      try {
        const res = await this.runScheduledScan(wsId, referenceDateIso);
        enqueued += res.enqueued;
        deduplicated += res.deduplicated;
      } catch (err) {
        errors.push({
          workspaceId: wsId,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
    this.lastScanAt = (/* @__PURE__ */ new Date()).toISOString();
    return {
      scannedWorkspaces: workspaceIds.length - errors.length,
      enqueued,
      deduplicated,
      errors
    };
  }
  async tick(maxBatch = 10) {
    if (this.isTicking) return 0;
    this.isTicking = true;
    let processed = 0;
    try {
      for (let i = 0; i < maxBatch; i++) {
        const evt = await this.db.claimNextPendingEvent(
          (/* @__PURE__ */ new Date()).toISOString(),
          this.workerId,
          this.leaseDurationMs
        );
        if (!evt) break;
        await this.processEvent(evt);
        processed += 1;
      }
      this.lastTickAt = (/* @__PURE__ */ new Date()).toISOString();
    } finally {
      this.isTicking = false;
    }
    return processed;
  }
  async processEvent(event, options) {
    const startedAt = (/* @__PURE__ */ new Date()).toISOString();
    const snap = await this.db.getWorkspace(event.workspaceId);
    const ws = snap.state;
    const matchedRules = ws.ai.workflowRules.filter(
      (r) => r.enabled && r.trigger === event.type
    );
    try {
      if (matchedRules.length === 0) {
        await this.db.recordWorkflowRun({
          workspaceId: event.workspaceId,
          eventId: event.id,
          ruleId: "none",
          ruleName: "\u041D\u0435\u0442 \u0430\u043A\u0442\u0438\u0432\u043D\u044B\u0445 \u043F\u0440\u0430\u0432\u0438\u043B",
          status: "skipped",
          steps: [
            { step: "1_detect_event", status: "ok", detail: `\u041F\u043E\u043B\u0443\u0447\u0435\u043D\u043E \u0441\u043E\u0431\u044B\u0442\u0438\u0435 ${event.type} (worker: ${this.workerId}).`, timestamp: startedAt },
            { step: "2_match_rules", status: "skipped", detail: "\u0410\u043A\u0442\u0438\u0432\u043D\u044B\u0435 \u043F\u0440\u0430\u0432\u0438\u043B\u0430 \u0434\u043B\u044F \u044D\u0442\u043E\u0433\u043E \u0442\u0438\u043F\u0430 \u0441\u043E\u0431\u044B\u0442\u0438\u044F \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B.", timestamp: (/* @__PURE__ */ new Date()).toISOString() }
          ],
          error: null,
          startedAt,
          completedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
        await this.db.completeEvent(event.id);
        this.processedThisBoot += 1;
        return;
      }
      const analysis = await analyzeEventWithAi({
        db: this.db,
        event,
        aiClient: this.aiClientProvider(),
        forceDeterministic: options?.forceDeterministic
      });
      for (const rule of matchedRules) {
        const steps = [
          {
            step: "1_detect_event",
            status: "ok",
            detail: `${event.type}: ${event.title} (worker: ${this.workerId})`,
            timestamp: startedAt
          },
          {
            step: "2_retrieve_context",
            status: "ok",
            detail: analysis.evidenceUsed.length > 0 ? analysis.evidenceUsed.join(" \xB7 ") : `\u041C\u043E\u0434\u0443\u043B\u044C ${event.moduleId} (\u043F\u0440\u044F\u043C\u044B\u0445 \u0441\u0432\u044F\u0437\u0435\u0439 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E)`,
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          },
          {
            step: "3_ai_analyze",
            status: "ok",
            detail: `[${analysis.engine}${analysis.model ? `:${analysis.model}` : ""}] ${analysis.summary}${analysis.insufficientEvidence ? " \xB7 \u043D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u0434\u0430\u043D\u043D\u044B\u0445" : ""}${analysis.needsHumanAttention ? " \xB7 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u043D\u0438\u043C\u0430\u043D\u0438\u0435 \u0447\u0435\u043B\u043E\u0432\u0435\u043A\u0430" : ""}`,
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          }
        ];
        const shouldEscalate = analysis.shouldEscalate || analysis.insufficientEvidence || event.severity === "critical";
        const decision = await this.db.checkPolicy(rule.permissionLevel, event.workspaceId);
        const allowAuto = decision === "auto" && rule.autoRunLowRisk && !shouldEscalate && !analysis.needsHumanAttention && rule.actionType === "create_task";
        const toolName = rule.actionType === "flag_risk" || analysis.suggestedTool === "flagBusinessRisk" ? "flagBusinessRisk" : "createTask";
        const toolArgs = {
          title: analysis.suggestedTitle || `[AI] ${event.title}`,
          moduleId: event.moduleId,
          targetEntityId: event.entityId ?? void 0,
          assigneeId: event.responsibleEmployeeId ?? void 0,
          priority: analysis.priority === "critical" || analysis.priority === "high" ? "high" : "medium",
          reasoning: `\u0410\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u044F \xAB${rule.name}\xBB (${analysis.engine}). ${analysis.suggestedReasoning}${analysis.insufficientEvidence ? " [\u0412\u043D\u0438\u043C\u0430\u043D\u0438\u0435: \u043D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u0434\u0430\u043D\u043D\u044B\u0445 \u0434\u043B\u044F \u0430\u0432\u0442\u043E\u0437\u0430\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F]" : ""}`
        };
        const idemKey = `wf:${event.id}:${rule.id}`;
        const execResult = await agentToolRegistry.execute({
          db: this.db,
          name: toolName,
          args: toolArgs,
          idempotencyKey: idemKey,
          actor: {
            type: "worker",
            id: `workflow:${rule.id}`,
            bypassApproval: allowAuto
          },
          workspaceId: event.workspaceId
        });
        if (execResult.status === "approval_required") {
          steps.push({
            step: "4_approval_gate",
            status: "awaiting_approval",
            detail: String(execResult.result.message ?? "\u0417\u0430\u043F\u0440\u043E\u0448\u0435\u043D\u043E \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435 \u0447\u0435\u043B\u043E\u0432\u0435\u043A\u0430."),
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          });
          await this.db.recordWorkflowRun({
            workspaceId: event.workspaceId,
            eventId: event.id,
            ruleId: rule.id,
            ruleName: rule.name,
            status: "awaiting_approval",
            steps,
            error: null,
            startedAt,
            completedAt: (/* @__PURE__ */ new Date()).toISOString()
          });
        } else if (execResult.ok) {
          steps.push({
            step: "4_execute_action",
            status: "ok",
            detail: String(execResult.result.summary ?? "\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E."),
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          });
          await this.db.recordWorkflowRun({
            workspaceId: event.workspaceId,
            eventId: event.id,
            ruleId: rule.id,
            ruleName: rule.name,
            status: "completed",
            steps,
            error: null,
            startedAt,
            completedAt: (/* @__PURE__ */ new Date()).toISOString()
          });
        } else {
          steps.push({
            step: "4_execute_action",
            status: "failed",
            detail: String(execResult.result.error ?? "\u041E\u0448\u0438\u0431\u043A\u0430 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F."),
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          });
          await this.db.recordWorkflowRun({
            workspaceId: event.workspaceId,
            eventId: event.id,
            ruleId: rule.id,
            ruleName: rule.name,
            status: "failed",
            steps,
            error: String(execResult.result.error ?? "\u041E\u0448\u0438\u0431\u043A\u0430"),
            startedAt,
            completedAt: (/* @__PURE__ */ new Date()).toISOString()
          });
        }
        const latest = await this.db.getWorkspace(event.workspaceId);
        const ruleRef = latest.state.ai.workflowRules.find((r) => r.id === rule.id);
        if (ruleRef) {
          ruleRef.executionCount += 1;
          ruleRef.lastTriggeredAt = (/* @__PURE__ */ new Date()).toISOString();
          await this.db.saveWorkspace(latest.state, latest.version, event.workspaceId);
        }
      }
      await this.db.completeEvent(event.id);
      this.processedThisBoot += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "\u0421\u0431\u043E\u0439 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438 \u0441\u043E\u0431\u044B\u0442\u0438\u044F \u0432 \u0432\u043E\u0440\u043A\u0435\u0440\u0435.";
      const nextStatus = await this.db.failEvent(event.id, msg);
      this.failedThisBoot += 1;
      await this.db.appendAudit({
        workspaceId: event.workspaceId,
        actorType: "worker",
        actorId: this.workerId,
        initiatingEvent: `event:${event.id}`,
        targetModule: event.moduleId,
        targetEntityId: event.entityId,
        operation: "process_event",
        permissionLevel: "workflow",
        permissionDecision: "auto",
        approvalId: null,
        payloadHash: null,
        status: "failed",
        resultSummary: nextStatus === "dead_letter" ? "\u0421\u043E\u0431\u044B\u0442\u0438\u0435 \u043F\u0435\u0440\u0435\u043D\u0435\u0441\u0435\u043D\u043E \u0432 dead_letter \u043F\u043E\u0441\u043B\u0435 \u0432\u0441\u0435\u0445 \u043F\u043E\u043F\u044B\u0442\u043E\u043A." : "\u0417\u0430\u043F\u043B\u0430\u043D\u0438\u0440\u043E\u0432\u0430\u043D \u043F\u043E\u0432\u0442\u043E\u0440 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0438 \u0441\u043E\u0431\u044B\u0442\u0438\u044F.",
        errorMessage: msg
      });
    }
  }
};

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path3.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var MODEL_NAME = process.env.GEMINI_MODEL || "gemini-helium";
var AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 75e3);
var IS_PROD = process.env.NODE_ENV === "production";
function logJson(level, event, meta) {
  const entry = {
    ts: (/* @__PURE__ */ new Date()).toISOString(),
    level,
    event,
    ...meta ?? {}
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
function safeString(val, maxLen) {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}
function stripJsonFence2(text) {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}
function extractHttpStatus(err) {
  if (err && typeof err === "object") {
    const rec = err;
    if (typeof rec.status === "number" && rec.status >= 400 && rec.status < 600) return rec.status;
    if (typeof rec.code === "number" && rec.code >= 400 && rec.code < 600) return rec.code;
  }
  return 502;
}
function withTimeout3(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`\u041F\u0440\u0435\u0432\u044B\u0448\u0435\u043D\u043E \u0432\u0440\u0435\u043C\u044F \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u044F (${Math.round(ms / 1e3)}\u0441): ${label}.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
function createRateLimiter(maxRequests, windowMs) {
  const buckets = /* @__PURE__ */ new Map();
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const existing = buckets.get(ip);
    if (!existing || existing.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({ error: "\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u0432. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443 \u043F\u043E\u0437\u0436\u0435." });
      return;
    }
    existing.count += 1;
    next();
  };
}
var DRAFT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string" },
    sentiment: { type: "string", enum: ["positive", "neutral", "negative", "urgent"] },
    urgency: { type: "string", enum: ["low", "medium", "high"] },
    draftReply: { type: "string" },
    reasoning: { type: "string" },
    shouldEscalate: { type: "boolean" },
    escalationReason: { type: "string" },
    suggestedFollowUpTask: { type: "string" }
  },
  required: [
    "intent",
    "sentiment",
    "urgency",
    "draftReply",
    "reasoning",
    "shouldEscalate",
    "escalationReason",
    "suggestedFollowUpTask"
  ]
};
async function buildAuthenticatedIntegrationHealth(db, worker, workspaceId) {
  const aiConfigured = Boolean(getGeminiClient());
  const storageEnv = inspectStorageEnvironment();
  const [dbHealth, executionEngine, queueStats, pendingApprovalRows, wfRuns] = await Promise.all([
    Promise.resolve(db.checkHealth()),
    worker.getExecutionQueue().verifyConnection(),
    Promise.resolve(db.getQueueStats(workspaceId)),
    Promise.resolve(db.listApprovals(workspaceId, "pending")),
    Promise.resolve(db.listWorkflowRuns(workspaceId, 50))
  ]);
  const workerStatus = worker.getStatus();
  const pendingApprovals = pendingApprovalRows.length;
  const failedWorkflows = wfRuns.filter((r) => r.status === "failed").length;
  const channels = getChannelStatuses();
  return {
    ai: {
      configured: aiConfigured,
      provider: "Gemini API (Interactions)",
      model: MODEL_NAME,
      status: aiConfigured ? "connected" : "not_configured"
    },
    database: dbHealth,
    storage: storageEnv,
    executionEngine,
    worker: {
      ...workerStatus,
      queue: queueStats,
      failedWorkflows,
      pendingApprovals,
      toolsCount: agentToolRegistry.list().length
    },
    channels: [
      ...channels,
      {
        id: "postgresql",
        name: "Cloud SQL PostgreSQL",
        configured: storageEnv.mode === "production_postgres",
        state: storageEnv.mode === "production_postgres" ? dbHealth.ok ? "connected" : "error" : "disconnected",
        details: dbHealth.error || storageEnv.warning || storageEnv.providerLabel
      },
      {
        id: "execution_queue",
        name: "\u041E\u0447\u0435\u0440\u0435\u0434\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F (Cloud Tasks / Pub/Sub)",
        configured: executionEngine.mode !== "local_in_process_worker",
        state: executionEngine.state,
        details: executionEngine.details
      }
    ],
    serverTime: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function validateWorkspaceMutationPermissions(role, currentState, nextStateRaw) {
  if (!nextStateRaw || typeof nextStateRaw !== "object") {
    return {
      allowed: false,
      code: "INVALID_WORKSPACE_PAYLOAD",
      section: "state",
      reason: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u043E\u0435 \u0442\u0435\u043B\u043E \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438."
    };
  }
  const nextState = nextStateRaw;
  if (nextState.ai && "approvals" in nextState.ai && canonicalHash(nextState.ai.approvals ?? []) !== canonicalHash(currentState.ai.approvals ?? [])) {
    return {
      allowed: false,
      code: "APPROVAL_MUTATION_FORBIDDEN",
      section: "ai.approvals",
      reason: "\u041E\u0447\u0435\u0440\u0435\u0434\u044C \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0439 \u0437\u0430\u0449\u0438\u0449\u0435\u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u043E\u0439 \u043C\u0430\u0448\u0438\u043D\u043E\u0439 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0439. \u0418\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439\u0442\u0435 /api/approvals \u0438 /api/approvals/:id/decide."
    };
  }
  if (!hasCapability(role, "manage_integrations")) {
    if (nextState.company && canonicalHash(nextState.company) !== canonicalHash(currentState.company)) {
      return {
        allowed: false,
        code: "FORBIDDEN_SECTION_MUTATION",
        section: "company",
        reason: `\u0420\u043E\u043B\u044C ${role} \u043D\u0435 \u0438\u043C\u0435\u0435\u0442 \u043F\u0440\u0430\u0432 \u043D\u0430 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u043E\u0444\u0438\u043B\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438.`
      };
    }
    if (nextState.modules && canonicalHash(nextState.modules) !== canonicalHash(currentState.modules)) {
      return {
        allowed: false,
        code: "FORBIDDEN_SECTION_MUTATION",
        section: "modules",
        reason: `\u0420\u043E\u043B\u044C ${role} \u043D\u0435 \u0438\u043C\u0435\u0435\u0442 \u043F\u0440\u0430\u0432 \u043D\u0430 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u044B \u043C\u043E\u0434\u0443\u043B\u0435\u0439 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438.`
      };
    }
    if (nextState.edges && canonicalHash(nextState.edges) !== canonicalHash(currentState.edges)) {
      return {
        allowed: false,
        code: "FORBIDDEN_SECTION_MUTATION",
        section: "edges",
        reason: `\u0420\u043E\u043B\u044C ${role} \u043D\u0435 \u0438\u043C\u0435\u0435\u0442 \u043F\u0440\u0430\u0432 \u043D\u0430 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0441\u0432\u044F\u0437\u0435\u0439 \u043C\u0435\u0436\u0434\u0443 \u043C\u043E\u0434\u0443\u043B\u044F\u043C\u0438.`
      };
    }
    if (nextState.ai?.permissions && canonicalHash(nextState.ai.permissions) !== canonicalHash(currentState.ai.permissions)) {
      return {
        allowed: false,
        code: "FORBIDDEN_SECTION_MUTATION",
        section: "ai.permissions",
        reason: `\u0420\u043E\u043B\u044C ${role} \u043D\u0435 \u0438\u043C\u0435\u0435\u0442 \u043F\u0440\u0430\u0432 \u043D\u0430 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u043C\u0430\u0442\u0440\u0438\u0446\u044B \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0439 AI.`
      };
    }
  }
  if (!hasCapability(role, "manage_automations") && nextState.ai?.workflowRules && canonicalHash(nextState.ai.workflowRules) !== canonicalHash(currentState.ai.workflowRules)) {
    return {
      allowed: false,
      code: "FORBIDDEN_SECTION_MUTATION",
      section: "ai.workflowRules",
      reason: `\u0420\u043E\u043B\u044C ${role} \u043D\u0435 \u0438\u043C\u0435\u0435\u0442 \u043F\u0440\u0430\u0432 \u043D\u0430 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u0430\u0432\u0438\u043B \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438.`
    };
  }
  if (!hasCapability(role, "approve_actions") && nextState.ai?.communicationMode && nextState.ai.communicationMode !== currentState.ai.communicationMode) {
    return {
      allowed: false,
      code: "FORBIDDEN_SECTION_MUTATION",
      section: "ai.communicationMode",
      reason: `\u0420\u043E\u043B\u044C ${role} \u043D\u0435 \u0438\u043C\u0435\u0435\u0442 \u043F\u0440\u0430\u0432 \u043D\u0430 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0440\u0435\u0436\u0438\u043C\u0430 \u043A\u043E\u043C\u043C\u0443\u043D\u0438\u043A\u0430\u0446\u0438\u0439 Company AI.`
    };
  }
  if (role === "employee" && nextState.employees && canonicalHash(nextState.employees) !== canonicalHash(currentState.employees)) {
    return {
      allowed: false,
      code: "FORBIDDEN_SECTION_MUTATION",
      section: "employees",
      reason: "\u0421\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A \u043D\u0435 \u043C\u043E\u0436\u0435\u0442 \u0438\u0437\u043C\u0435\u043D\u044F\u0442\u044C \u0441\u043F\u0440\u0430\u0432\u043E\u0447\u043D\u0438\u043A \u0441\u043E\u0442\u0440\u0443\u0434\u043D\u0438\u043A\u043E\u0432 \u0438 \u043E\u0440\u0433\u0441\u0442\u0440\u0443\u043A\u0442\u0443\u0440\u0443."
    };
  }
  if (nextState.ai?.permissions?.sensitive === "auto") {
    nextState.ai.permissions.sensitive = "approval";
  }
  return { allowed: true, nextState };
}
function createApp(options) {
  const db = options?.db ?? new CompanyDatabase();
  const worker = options?.worker ?? new EventWorker(db, {
    aiClientProvider: getGeminiClient
  });
  const loginLimiter = createLoginRateLimiter(8, 15 * 6e4);
  const auth = requireAuth(db);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    const incoming = req.headers["x-request-id"];
    const reqId = typeof incoming === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming) ? incoming : crypto6.randomUUID();
    req.requestId = reqId;
    res.setHeader("X-Request-Id", reqId);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    const started = Date.now();
    res.on("finish", () => {
      if (req.path.startsWith("/api/")) {
        logJson(res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info", "http_request", {
          requestId: reqId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - started
        });
      }
    });
    next();
  });
  app.use(
    express.json({
      limit: "2mb",
      verify: (req, _res, buf) => {
        req.rawBody = Buffer.from(buf);
      }
    })
  );
  app.use("/api", createRateLimiter(240, 6e4));
  app.use("/api/ai", createRateLimiter(30, 6e4));
  app.get("/api/health", async (_req, res) => {
    const storageEnv = inspectStorageEnvironment();
    const engine = getExecutionEngineStatus();
    const dbHealth = await db.checkHealth();
    const dbOk = dbHealth.ok;
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      status: dbOk ? "healthy" : "degraded",
      storageMode: storageEnv.mode,
      executionEngineMode: engine.mode,
      serverTime: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.get("/business-os-full-project.zip", (_req, res) => {
    const zipPath = path3.resolve(__dirname, "public", "business-os-full-project.zip");
    if (!fs3.existsSync(zipPath)) {
      res.status(404).json({ error: "\u0410\u0440\u0445\u0438\u0432 \u043F\u0440\u043E\u0435\u043A\u0442\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D." });
      return;
    }
    res.download(zipPath, "business-os-full-project.zip");
  });
  app.get("/api/auth/status", async (_req, res) => {
    const hasOwner = await db.countUsers() > 0;
    const hasSetupToken = Boolean(process.env.OWNER_SETUP_TOKEN?.trim());
    const prodMode = process.env.NODE_ENV === "production";
    res.json({
      hasOwner,
      requiresSetupToken: hasSetupToken || prodMode,
      setupBlockedMissingProdToken: prodMode && !hasSetupToken && !hasOwner
    });
  });
  app.post("/api/auth/setup-owner", async (req, res) => {
    if (await db.countUsers() > 0) {
      res.status(403).json({
        error: "\u0412\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u0441\u0438\u0441\u0442\u0435\u043C\u044B \u0443\u0436\u0435 \u0441\u043E\u0437\u0434\u0430\u043D. \u041F\u043E\u0432\u0442\u043E\u0440\u043D\u0430\u044F \u0438\u043D\u0438\u0446\u0438\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u044F \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u0430.",
        code: "OWNER_ALREADY_EXISTS"
      });
      return;
    }
    const tokenCheck = verifyOwnerSetupToken(
      typeof req.body?.setupToken === "string" ? req.body.setupToken : void 0
    );
    if (!tokenCheck.allowed) {
      res.status(403).json({
        error: tokenCheck.reason,
        code: tokenCheck.code ?? "SETUP_TOKEN_INVALID"
      });
      return;
    }
    const email = safeString(req.body?.email, 160);
    const name = safeString(req.body?.name, 120);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const companyName = safeString(req.body?.companyName, 120);
    if (!email.includes("@") || !name || password.length < 10) {
      res.status(400).json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 email, \u0438\u043C\u044F \u0438 \u043F\u0430\u0440\u043E\u043B\u044C \u0434\u043B\u0438\u043D\u043E\u0439 \u043D\u0435 \u043C\u0435\u043D\u0435\u0435 10 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432." });
      return;
    }
    try {
      const { user, token } = await db.claimFirstOwner({
        email,
        name,
        password,
        workspaceId: DEFAULT_WORKSPACE_ID,
        companyName: companyName || "\u041E\u0441\u043D\u043E\u0432\u043D\u0430\u044F \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u044F"
      });
      await db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: "user",
        actorId: user.email,
        initiatingEvent: "owner_bootstrap",
        targetModule: "employees",
        targetEntityId: user.id,
        operation: "setup_owner",
        permissionLevel: "sensitive",
        permissionDecision: "approved",
        approvalId: null,
        payloadHash: canonicalHash({ email: user.email, role: "owner" }),
        status: "ok",
        resultSummary: `\u0412\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0430 \u043E\u0434\u043D\u043E\u043A\u0440\u0430\u0442\u043D\u0430\u044F \u0438\u043D\u0438\u0446\u0438\u0430\u043B\u0438\u0437\u0430\u0446\u0438\u044F \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 ${user.email}.`,
        errorMessage: null
      });
      res.status(201).json({ user, token });
    } catch (err) {
      if (err instanceof OwnerExistsError) {
        res.status(403).json({
          error: err.message,
          code: "OWNER_ALREADY_EXISTS"
        });
        return;
      }
      res.status(409).json({
        error: err instanceof Error ? err.message : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430."
      });
    }
  });
  app.post("/api/auth/register", (_req, res) => {
    res.status(403).json({
      error: "\u0421\u0432\u043E\u0431\u043E\u0434\u043D\u0430\u044F \u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u044F \u043E\u0442\u043A\u043B\u044E\u0447\u0435\u043D\u0430. \u0417\u0430\u043F\u0440\u043E\u0441\u0438\u0442\u0435 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u0443 \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 \u0438\u043B\u0438 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430.",
      code: "REGISTRATION_DISABLED"
    });
  });
  app.post("/api/auth/login", async (req, res) => {
    const email = safeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const limiterKey = `${ip}:${email}`;
    const gate = loginLimiter.check(limiterKey);
    if (!gate.allowed) {
      res.status(429).json({
        error: `\u0421\u043B\u0438\u0448\u043A\u043E\u043C \u043C\u043D\u043E\u0433\u043E \u043D\u0435\u0443\u0434\u0430\u0447\u043D\u044B\u0445 \u043F\u043E\u043F\u044B\u0442\u043E\u043A \u0432\u0445\u043E\u0434\u0430. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 ${gate.retryAfterSec} \u0441.`,
        code: "LOGIN_RATE_LIMITED"
      });
      return;
    }
    const user = await db.authenticateUser(email, password);
    if (!user) {
      loginLimiter.recordFailure(limiterKey);
      res.status(401).json({ error: "\u041D\u0435\u0432\u0435\u0440\u043D\u044B\u0439 email \u0438\u043B\u0438 \u043F\u0430\u0440\u043E\u043B\u044C.", code: "INVALID_CREDENTIALS" });
      return;
    }
    loginLimiter.reset(limiterKey);
    const token = await db.createSession(user.id);
    await db.appendAudit({
      workspaceId: user.workspaceId,
      actorType: "user",
      actorId: user.email,
      initiatingEvent: "auth_login",
      targetModule: "employees",
      targetEntityId: user.id,
      operation: "login",
      permissionLevel: "read",
      permissionDecision: "auto",
      approvalId: null,
      payloadHash: null,
      status: "ok",
      resultSummary: `\u0412\u0445\u043E\u0434 \u0432 \u0441\u0438\u0441\u0442\u0435\u043C\u0443 (${user.role}).`,
      errorMessage: null
    });
    res.json({ user, token });
  });
  app.post("/api/auth/accept-invite", async (req, res) => {
    const inviteToken = safeString(req.body?.inviteToken, 200);
    const name = safeString(req.body?.name, 120);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!inviteToken || !name || password.length < 10) {
      res.status(400).json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u0442\u043E\u043A\u0435\u043D \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F, \u0438\u043C\u044F \u0438 \u043F\u0430\u0440\u043E\u043B\u044C \u043D\u0435 \u043C\u0435\u043D\u0435\u0435 10 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432." });
      return;
    }
    try {
      const user = await db.acceptInvitation({ inviteToken, name, password });
      const token = await db.createSession(user.id);
      await db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: "user",
        actorId: user.email,
        initiatingEvent: "auth_accept_invite",
        targetModule: "employees",
        targetEntityId: user.id,
        operation: "accept_invitation",
        permissionLevel: "sensitive",
        permissionDecision: "approved",
        approvalId: null,
        payloadHash: canonicalHash({ email: user.email, role: user.role }),
        status: "ok",
        resultSummary: `\u041F\u0440\u0438\u043D\u044F\u0442\u043E \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435: ${user.email} (${user.role}).`,
        errorMessage: null
      });
      res.status(201).json({ user, token });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u0440\u0438\u043D\u044F\u0442\u044C \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435." });
    }
  });
  const webhookRateLimiter = createRateLimiter(120, 6e4);
  const handleInboundWebhook = async (req, res) => {
    const channel = safeString(req.params.channel, 30);
    if (!["telegram", "whatsapp", "crm_webhook"].includes(channel)) {
      res.status(404).json({ error: "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u043A\u0430\u043D\u0430\u043B webhook." });
      return;
    }
    const explicitWorkspaceId = req.params.workspaceId ? safeString(req.params.workspaceId, 80) : void 0;
    if (explicitWorkspaceId && !await db.workspaceExists(explicitWorkspaceId)) {
      res.status(404).json({ error: "\u0423\u043A\u0430\u0437\u0430\u043D\u043D\u0430\u044F \u0440\u0430\u0431\u043E\u0447\u0430\u044F \u043E\u0431\u043B\u0430\u0441\u0442\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.", code: "UNKNOWN_WORKSPACE" });
      return;
    }
    const rawBody = req.rawBody ?? Buffer.alloc(0);
    const sigHeader = req.headers["x-telegram-bot-api-secret-token"] || req.headers["x-hub-signature-256"] || req.headers["x-webhook-signature"];
    const sig = verifyWebhookSignatureRaw(channel, rawBody, sigHeader);
    if (!sig.valid) {
      res.status(401).json({ error: sig.reason });
      return;
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const messages = [];
    const statusUpdates = [];
    if (channel === "telegram") {
      const parsed = parseTelegramUpdate(body);
      if (parsed) messages.push(parsed);
    } else if (channel === "whatsapp") {
      const parsed = parseWhatsAppWebhook(body);
      messages.push(...parsed.messages);
      statusUpdates.push(...parsed.statuses);
    } else {
      const parsed = parseCrmWebhook(body);
      if (parsed) messages.push(parsed);
    }
    let updatedStatuses = 0;
    let quarantinedCount = 0;
    for (const st of statusUpdates) {
      const statusResult = await db.updateDeliveryStatusByExternalId({
        workspaceId: explicitWorkspaceId,
        channel,
        externalMessageId: st.externalMessageId,
        status: st.status,
        error: st.error ?? null
      });
      if (statusResult.updated) {
        updatedStatuses += 1;
      } else if (statusResult.reason === "ambiguous_workspace") {
        quarantinedCount += 1;
        await db.quarantineWebhookMessage({
          channel,
          externalMessageId: `status:${st.externalMessageId}`,
          senderExternalId: st.externalMessageId,
          reason: "ambiguous_delivery_status_workspace",
          payload: {
            externalMessageId: st.externalMessageId,
            status: st.status,
            error: st.error ?? null
          }
        });
      }
    }
    const enqueuedEvents = [];
    let deduplicatedCount = 0;
    for (const msg of messages) {
      const target = await db.resolveWebhookTarget({
        channel,
        senderExternalId: msg.senderExternalId,
        explicitWorkspaceId,
        payloadClientId: msg.clientId
      });
      if (!target.resolved) {
        quarantinedCount += 1;
        await db.quarantineWebhookMessage({
          channel,
          externalMessageId: msg.externalMessageId,
          senderExternalId: msg.senderExternalId,
          reason: target.reason,
          payload: {
            senderName: msg.senderName ?? null,
            clientId: msg.clientId ?? null,
            explicitWorkspaceId: explicitWorkspaceId ?? null,
            textPreview: msg.text.slice(0, 240)
          }
        });
        continue;
      }
      const isNew = await db.registerWebhookMessage(msg.externalMessageId, channel, target.workspaceId);
      if (!isNew) {
        deduplicatedCount += 1;
        continue;
      }
      const cls = classifyTextDeterministic(msg.text);
      const enq = await db.enqueueEvent({
        workspaceId: target.workspaceId,
        idempotencyKey: `webhook:${target.workspaceId}:${channel}:${msg.externalMessageId}`,
        type: cls.shouldEscalate ? "customer_complaint" : "new_message",
        severity: cls.shouldEscalate ? "critical" : cls.urgency === "high" ? "warning" : "info",
        title: `\u0412\u0445\u043E\u0434\u044F\u0449\u0435\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 (${channel})${msg.senderName ? ` \u043E\u0442 ${msg.senderName}` : ""}`,
        description: msg.text,
        moduleId: "clients",
        entityId: target.clientId,
        payload: {
          channel,
          externalMessageId: msg.externalMessageId,
          senderExternalId: msg.senderExternalId,
          senderName: msg.senderName ?? null,
          matchedBinding: target.matchedBinding,
          classification: cls
        }
      });
      enqueuedEvents.push(enq.event.id);
    }
    res.status(202).json({
      ok: true,
      receivedMessages: messages.length,
      enqueuedEvents,
      deduplicatedCount,
      quarantinedCount,
      updatedStatuses
    });
  };
  app.post("/api/webhooks/:channel", webhookRateLimiter, handleInboundWebhook);
  app.post("/api/webhooks/:channel/:workspaceId", webhookRateLimiter, handleInboundWebhook);
  app.post("/api/worker/push", async (req, res) => {
    const rawBody = req.rawBody ?? Buffer.alloc(0);
    const sigHeader = req.headers["x-worker-push-signature"];
    const sig = verifyWorkerPushSignature(rawBody, sigHeader);
    if (!sig.valid) {
      res.status(401).json({ error: sig.reason, code: "INVALID_WORKER_SIGNATURE" });
      return;
    }
    const eventId = safeString(req.body?.eventId, 120);
    if (!eventId) {
      res.status(400).json({ error: "\u041E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 eventId \u0432 \u0442\u0435\u043B\u0435 \u0437\u0430\u0434\u0430\u0447\u0438 \u0432\u043E\u0440\u043A\u0435\u0440\u0430." });
      return;
    }
    const evt = db.getEventById ? await db.getEventById(eventId) : null;
    if (!evt) {
      res.status(404).json({ error: `\u0421\u043E\u0431\u044B\u0442\u0438\u0435 "${eventId}" \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E.` });
      return;
    }
    if (evt.status === "completed") {
      res.json({ ok: true, skipped: true, status: evt.status });
      return;
    }
    await worker.processEvent(evt);
    const updated = db.getEventById ? await db.getEventById(eventId) : null;
    res.json({ ok: true, eventId: evt.id, status: updated?.status ?? "processed" });
  });
  app.get("/api/auth/me", auth, rejectIdentitySpoofing, (req, res) => {
    res.json({ authenticated: true, user: getVerifiedUser(req) });
  });
  app.post("/api/auth/logout", auth, rejectIdentitySpoofing, async (req, res) => {
    if (req.authToken) await db.deleteSession(req.authToken);
    res.json({ ok: true });
  });
  app.get("/api/integrations/health", auth, rejectIdentitySpoofing, async (req, res) => {
    const user = getVerifiedUser(req);
    res.json(await buildAuthenticatedIntegrationHealth(db, worker, user.workspaceId));
  });
  app.get("/api/users", auth, rejectIdentitySpoofing, requireCapability("manage_users"), async (req, res) => {
    const user = getVerifiedUser(req);
    res.json({ users: await db.listUsersByWorkspace(user.workspaceId) });
  });
  app.patch("/api/users/:id/role", auth, rejectIdentitySpoofing, requireCapability("manage_users"), async (req, res) => {
    const actor = getVerifiedUser(req);
    const targetId = safeString(req.params.id, 80);
    const nextRole = safeString(req.body?.role, 30);
    if (!["admin", "manager", "employee"].includes(nextRole)) {
      res.status(400).json({ error: "\u0414\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0435 \u0440\u043E\u043B\u0438 \u0434\u043B\u044F \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F: admin, manager, employee." });
      return;
    }
    const wsUsers = await db.listUsersByWorkspace(actor.workspaceId);
    const target = wsUsers.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0432 \u0432\u0430\u0448\u0435\u0439 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438." });
      return;
    }
    if (target.role === "owner") {
      res.status(403).json({ error: "\u0420\u043E\u043B\u044C \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 \u043D\u0435\u043B\u044C\u0437\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0447\u0435\u0440\u0435\u0437 \u044D\u0442\u043E\u0442 \u043C\u0430\u0440\u0448\u0440\u0443\u0442." });
      return;
    }
    if (actor.role === "admin" && (target.role === "admin" || nextRole === "admin")) {
      res.status(403).json({ error: "\u0422\u043E\u043B\u044C\u043A\u043E \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u043C\u043E\u0436\u0435\u0442 \u043D\u0430\u0437\u043D\u0430\u0447\u0430\u0442\u044C \u0438\u043B\u0438 \u0438\u0437\u043C\u0435\u043D\u044F\u0442\u044C \u0440\u043E\u043B\u044C \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0430." });
      return;
    }
    const updated = await db.updateUserRole(targetId, actor.workspaceId, nextRole);
    await db.appendAudit({
      workspaceId: actor.workspaceId,
      actorType: "user",
      actorId: actor.email,
      initiatingEvent: "rbac_role_change",
      targetModule: "employees",
      targetEntityId: targetId,
      operation: "update_user_role",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: null,
      payloadHash: canonicalHash({ targetId, from: target.role, to: nextRole }),
      status: "ok",
      resultSummary: `\u0420\u043E\u043B\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F ${target.email} \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0430: ${target.role} \u2192 ${nextRole}.`,
      errorMessage: null
    });
    res.json({ user: updated });
  });
  app.post("/api/users/:id/revoke-sessions", auth, rejectIdentitySpoofing, requireCapability("manage_users"), async (req, res) => {
    const actor = getVerifiedUser(req);
    const targetId = safeString(req.params.id, 80);
    const target = (await db.listUsersByWorkspace(actor.workspaceId)).find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0432 \u0432\u0430\u0448\u0435\u0439 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438." });
      return;
    }
    const revokedCount = await db.revokeUserSessions(targetId);
    await db.appendAudit({
      workspaceId: actor.workspaceId,
      actorType: "user",
      actorId: actor.email,
      initiatingEvent: "session_revocation",
      targetModule: "employees",
      targetEntityId: targetId,
      operation: "revoke_user_sessions",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: null,
      payloadHash: canonicalHash({ targetId, revokedCount }),
      status: "ok",
      resultSummary: `\u041E\u0442\u043E\u0437\u0432\u0430\u043D\u043E \u0430\u043A\u0442\u0438\u0432\u043D\u044B\u0445 \u0441\u0435\u0441\u0441\u0438\u0439 \u0434\u043B\u044F ${target.email}: ${revokedCount}.`,
      errorMessage: null
    });
    res.json({ ok: true, revokedCount });
  });
  app.get("/api/invitations", auth, rejectIdentitySpoofing, requireCapability("manage_users"), async (req, res) => {
    const actor = getVerifiedUser(req);
    res.json({ invitations: await db.listInvitations(actor.workspaceId) });
  });
  app.post("/api/invitations", auth, rejectIdentitySpoofing, requireCapability("manage_users"), async (req, res) => {
    const actor = getVerifiedUser(req);
    const email = safeString(req.body?.email, 160).toLowerCase();
    const role = safeString(req.body?.role, 30);
    if (!email.includes("@") || !["admin", "manager", "employee"].includes(role)) {
      res.status(400).json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 email \u0438 \u0440\u043E\u043B\u044C (admin, manager, employee)." });
      return;
    }
    if (role === "admin" && actor.role !== "owner") {
      res.status(403).json({ error: "\u041F\u0440\u0438\u0433\u043B\u0430\u0448\u0430\u0442\u044C \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u0432 \u043C\u043E\u0436\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446." });
      return;
    }
    const { inviteToken, record } = await db.createInvitation({
      workspaceId: actor.workspaceId,
      email,
      role,
      createdBy: actor.email
    });
    await db.appendAudit({
      workspaceId: actor.workspaceId,
      actorType: "user",
      actorId: actor.email,
      initiatingEvent: "user_invite",
      targetModule: "employees",
      targetEntityId: null,
      operation: "create_invitation",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: null,
      payloadHash: canonicalHash({ email, role }),
      status: "ok",
      resultSummary: `\u0421\u043E\u0437\u0434\u0430\u043D\u043E \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u0435 \u0434\u043B\u044F ${email} \u0441 \u0440\u043E\u043B\u044C\u044E ${role}.`,
      errorMessage: null
    });
    res.status(201).json({
      inviteToken,
      invitation: {
        workspaceId: record.workspaceId,
        email: record.email,
        role: record.role,
        createdBy: record.createdBy,
        expiresAt: record.expiresAt,
        usedAt: record.usedAt,
        createdAt: record.createdAt
      }
    });
  });
  app.get("/api/channels/bindings", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    res.json({ bindings: await db.listChannelBindings(user.workspaceId) });
  });
  app.post("/api/channels/bindings", auth, rejectIdentitySpoofing, requireCapability("manage_channels"), async (req, res) => {
    const user = getVerifiedUser(req);
    const channel = safeString(req.body?.channel, 30);
    const externalId = safeString(req.body?.externalId, 120);
    const clientId = safeString(req.body?.clientId, 80);
    if (!["email", "telegram", "whatsapp", "crm_webhook"].includes(channel) || !externalId || !clientId) {
      res.status(400).json({ error: "\u041E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B channel, externalId \u0438 clientId." });
      return;
    }
    await db.bindChannelClient(user.workspaceId, channel, externalId, clientId);
    res.status(201).json({ ok: true, bindings: await db.listChannelBindings(user.workspaceId) });
  });
  app.get("/api/channels/quarantine", auth, rejectIdentitySpoofing, requireCapability("manage_channels"), async (req, res) => {
    const user = getVerifiedUser(req);
    const items = (await db.listWebhookQuarantine(100)).filter((item) => {
      const explicitWs = item.payload?.explicitWorkspaceId;
      return !explicitWs || explicitWs === user.workspaceId;
    });
    res.json({ quarantine: items });
  });
  app.get("/api/channels/deliveries", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    res.json({ deliveries: await db.listMessageDeliveries(user.workspaceId, 60) });
  });
  app.post("/api/channels/verify-smtp", auth, rejectIdentitySpoofing, requireCapability("manage_channels"), async (_req, res) => {
    const result = await verifySmtpConnection();
    res.status(result.ok ? 200 : 503).json(result);
  });
  app.post("/api/channels/verify", auth, rejectIdentitySpoofing, requireCapability("manage_channels"), async (req, res) => {
    const rawChannel = safeString(req.body?.channel, 30);
    const channel = ["email", "telegram", "whatsapp", "crm_webhook"].includes(rawChannel) ? rawChannel : void 0;
    const verification = await verifyChannelConnections(channel);
    res.json(verification);
  });
  app.get("/api/workspace", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    try {
      res.json(await db.getWorkspace(user.workspaceId));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438." });
    }
  });
  app.put("/api/workspace", auth, rejectIdentitySpoofing, requireCapability("write_records"), async (req, res) => {
    const user = getVerifiedUser(req);
    try {
      const current = await db.getWorkspace(user.workspaceId);
      const check = validateWorkspaceMutationPermissions(user.role, current.state, req.body?.state);
      if (!check.allowed) {
        await db.appendAudit({
          workspaceId: user.workspaceId,
          actorType: "user",
          actorId: user.email,
          initiatingEvent: "workspace_put_denied",
          targetModule: check.section,
          targetEntityId: null,
          operation: "put_workspace_denied",
          permissionLevel: "sensitive",
          permissionDecision: "denied",
          approvalId: null,
          payloadHash: canonicalHash({ role: user.role, section: check.section, code: check.code }),
          status: "denied",
          resultSummary: `\u041E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0441\u0435\u043A\u0446\u0438\u0438 ${check.section} \u0440\u043E\u043B\u044C\u044E ${user.role}: ${check.code}.`,
          errorMessage: check.reason
        });
        res.status(403).json({
          error: check.reason,
          code: check.code,
          section: check.section
        });
        return;
      }
      const expectedVersion = typeof req.body?.expectedVersion === "number" ? req.body.expectedVersion : void 0;
      const saved = await db.saveWorkspace(check.nextState, expectedVersion, user.workspaceId);
      res.json(saved);
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({
          error: err.message,
          currentVersion: err.currentVersion,
          latest: await db.getWorkspace(user.workspaceId)
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438." });
    }
  });
  app.put("/api/workspace/system-config", auth, rejectIdentitySpoofing, requireCapability("manage_integrations"), async (req, res) => {
    const user = getVerifiedUser(req);
    try {
      const current = await db.getWorkspace(user.workspaceId);
      const next = {
        ...current.state,
        company: req.body?.company ? req.body.company : current.state.company,
        modules: Array.isArray(req.body?.modules) ? req.body.modules : current.state.modules,
        edges: Array.isArray(req.body?.edges) ? req.body.edges : current.state.edges,
        ai: {
          ...current.state.ai,
          permissions: req.body?.permissions ? { ...current.state.ai.permissions, ...req.body.permissions, sensitive: "approval" } : current.state.ai.permissions
        },
        lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const expectedVersion = typeof req.body?.expectedVersion === "number" ? req.body.expectedVersion : current.version;
      const saved = await db.saveWorkspace(next, expectedVersion, user.workspaceId);
      await db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: "user",
        actorId: user.email,
        initiatingEvent: "system_config_update",
        targetModule: "company",
        targetEntityId: null,
        operation: "update_system_config",
        permissionLevel: "sensitive",
        permissionDecision: "approved",
        approvalId: null,
        payloadHash: canonicalHash({
          company: Boolean(req.body?.company),
          modules: Boolean(req.body?.modules),
          edges: Boolean(req.body?.edges),
          permissions: Boolean(req.body?.permissions)
        }),
        status: "ok",
        resultSummary: `\u041E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0430 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u0430\u044F \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u043C ${user.email} (${user.role}).`,
        errorMessage: null
      });
      res.json(saved);
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({
          error: err.message,
          currentVersion: err.currentVersion,
          latest: await db.getWorkspace(user.workspaceId)
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u0438 \u0441\u0438\u0441\u0442\u0435\u043C\u044B." });
    }
  });
  app.put("/api/workspace/automations", auth, rejectIdentitySpoofing, requireCapability("manage_automations"), async (req, res) => {
    const user = getVerifiedUser(req);
    try {
      const current = await db.getWorkspace(user.workspaceId);
      const next = {
        ...current.state,
        ai: {
          ...current.state.ai,
          workflowRules: Array.isArray(req.body?.workflowRules) ? req.body.workflowRules : current.state.ai.workflowRules,
          communicationMode: req.body?.communicationMode ?? current.state.ai.communicationMode
        },
        lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const expectedVersion = typeof req.body?.expectedVersion === "number" ? req.body.expectedVersion : current.version;
      const saved = await db.saveWorkspace(next, expectedVersion, user.workspaceId);
      await db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: "user",
        actorId: user.email,
        initiatingEvent: "automations_update",
        targetModule: "ai",
        targetEntityId: null,
        operation: "update_automations",
        permissionLevel: "workflow",
        permissionDecision: "approved",
        approvalId: null,
        payloadHash: canonicalHash({ rulesCount: saved.state.ai.workflowRules.length, mode: saved.state.ai.communicationMode }),
        status: "ok",
        resultSummary: `\u041E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u044B \u043F\u0440\u0430\u0432\u0438\u043B\u0430 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438 (${user.email}).`,
        errorMessage: null
      });
      res.json(saved);
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({
          error: err.message,
          currentVersion: err.currentVersion,
          latest: await db.getWorkspace(user.workspaceId)
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u043F\u0440\u0430\u0432\u0438\u043B \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u0438." });
    }
  });
  app.patch("/api/workspace/records", auth, rejectIdentitySpoofing, requireCapability("write_records"), async (req, res) => {
    const user = getVerifiedUser(req);
    const patch = req.body?.patch;
    if (!patch || typeof patch !== "object") {
      res.status(400).json({ error: "\u041E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u0435\u043D \u043E\u0431\u044A\u0435\u043A\u0442 patch \u0441 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u043C\u0438 \u043A\u043E\u043B\u043B\u0435\u043A\u0446\u0438\u044F\u043C\u0438." });
      return;
    }
    const allowedKeys = /* @__PURE__ */ new Set([
      "deals",
      "clients",
      "marketingChannels",
      "products",
      "orders",
      "productionJobs",
      "transactions",
      "tasks",
      "documents",
      "customItems",
      "auditLog"
    ]);
    for (const key of Object.keys(patch)) {
      if (!allowedKeys.has(key)) {
        res.status(403).json({
          error: `\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u0441\u0435\u043A\u0446\u0438\u0438 "${key}" \u0447\u0435\u0440\u0435\u0437 PATCH /api/workspace/records \u0437\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u043E.`,
          code: "FORBIDDEN_SECTION_MUTATION"
        });
        return;
      }
    }
    try {
      const current = await db.getWorkspace(user.workspaceId);
      const next = {
        ...current.state,
        ...patch,
        lastUpdatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      const expectedVersion = typeof req.body?.expectedVersion === "number" ? req.body.expectedVersion : current.version;
      res.json(await db.saveWorkspace(next, expectedVersion, user.workspaceId));
    } catch (err) {
      if (err instanceof ConflictError) {
        res.status(409).json({
          error: err.message,
          currentVersion: err.currentVersion,
          latest: await db.getWorkspace(user.workspaceId)
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0437\u0430\u043F\u0438\u0441\u0435\u0439." });
    }
  });
  app.get("/api/workspace/backups", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    res.json({ backups: await db.listBackups(user.workspaceId) });
  });
  app.post("/api/workspace/backups", auth, rejectIdentitySpoofing, requireCapability("import_reset"), async (req, res) => {
    const user = getVerifiedUser(req);
    const reason = safeString(req.body?.reason, 160) || "\u0420\u0443\u0447\u043D\u0430\u044F \u0440\u0435\u0437\u0435\u0440\u0432\u043D\u0430\u044F \u043A\u043E\u043F\u0438\u044F";
    res.status(201).json(await db.createBackup(reason, user.workspaceId));
  });
  app.post("/api/workspace/import", auth, rejectIdentitySpoofing, requireCapability("import_reset"), async (req, res) => {
    const user = getVerifiedUser(req);
    try {
      const saved = await db.importWorkspaceWithBackup(req.body?.state, user.email, user.workspaceId);
      res.json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0438\u043C\u043F\u043E\u0440\u0442\u0430 \u0440\u0430\u0431\u043E\u0447\u0435\u0439 \u043E\u0431\u043B\u0430\u0441\u0442\u0438." });
    }
  });
  app.post("/api/workspace/reset", auth, rejectIdentitySpoofing, requireCapability("import_reset"), async (req, res) => {
    const user = getVerifiedUser(req);
    try {
      const saved = await db.resetWorkspaceWithBackup(user.email, user.workspaceId);
      res.json(saved);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u0441\u0431\u0440\u043E\u0441\u0430 \u0434\u0430\u043D\u043D\u044B\u0445." });
    }
  });
  app.get("/api/memory", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    const kind = safeString(req.query.kind, 32);
    const query = safeString(req.query.query, 160);
    const moduleId = safeString(req.query.moduleId, 60);
    res.json({
      records: await db.listMemory({
        workspaceId: user.workspaceId,
        kind: kind || void 0,
        query: query || void 0,
        moduleId: moduleId || void 0,
        limit: 100
      })
    });
  });
  app.post("/api/memory", auth, rejectIdentitySpoofing, requireCapability("manage_memory"), async (req, res) => {
    const user = getVerifiedUser(req);
    const title = safeString(req.body?.title, 180);
    const content = safeString(req.body?.content, 3e3);
    if (!title || !content) {
      res.status(400).json({ error: "\u0417\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u0438 \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u043D\u0438\u0435 \u0437\u0430\u043F\u0438\u0441\u0438 \u043F\u0430\u043C\u044F\u0442\u0438 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B." });
      return;
    }
    const kind = ["knowledge", "operational", "conversation"].includes(safeString(req.body?.kind, 30)) ? safeString(req.body?.kind, 30) : "knowledge";
    const verification = ["confirmed", "inferred", "recommendation"].includes(safeString(req.body?.verification, 30)) ? safeString(req.body?.verification, 30) : "confirmed";
    const rec = await db.createMemory({
      workspaceId: user.workspaceId,
      kind,
      category: safeString(req.body?.category, 80) || "\u0411\u0430\u0437\u0430 \u0437\u043D\u0430\u043D\u0438\u0439",
      title,
      content,
      verification,
      source: safeString(req.body?.source, 120) || `user:${user.email}`,
      moduleId: safeString(req.body?.moduleId, 60) || null,
      entityId: safeString(req.body?.entityId, 80) || null
    });
    await db.appendAudit({
      workspaceId: user.workspaceId,
      actorType: "user",
      actorId: user.email,
      initiatingEvent: "memory_create",
      targetModule: rec.moduleId ?? "company",
      targetEntityId: rec.id,
      operation: "create_memory",
      permissionLevel: "write",
      permissionDecision: "auto",
      approvalId: null,
      payloadHash: canonicalHash({ title, kind, verification }),
      status: "ok",
      resultSummary: `\u0414\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0430 \u0437\u0430\u043F\u0438\u0441\u044C \u043F\u0430\u043C\u044F\u0442\u0438 \xAB${rec.title}\xBB (${rec.verification}).`,
      errorMessage: null
    });
    res.status(201).json({ record: rec });
  });
  app.patch("/api/memory/:id", auth, rejectIdentitySpoofing, requireCapability("manage_memory"), async (req, res) => {
    const user = getVerifiedUser(req);
    const id = safeString(req.params.id, 80);
    const updated = await db.updateMemory(
      id,
      {
        title: typeof req.body?.title === "string" ? req.body.title : void 0,
        content: typeof req.body?.content === "string" ? req.body.content : void 0,
        category: typeof req.body?.category === "string" ? req.body.category : void 0,
        verification: ["confirmed", "inferred", "recommendation"].includes(safeString(req.body?.verification, 30)) ? safeString(req.body?.verification, 30) : void 0
      },
      user.workspaceId
    );
    if (!updated) {
      res.status(404).json({ error: "\u0417\u0430\u043F\u0438\u0441\u044C \u043F\u0430\u043C\u044F\u0442\u0438 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430." });
      return;
    }
    res.json({ record: updated });
  });
  app.delete("/api/memory/:id", auth, rejectIdentitySpoofing, requireCapability("manage_memory"), async (req, res) => {
    const user = getVerifiedUser(req);
    const deleted = await db.deleteMemory(safeString(req.params.id, 80), user.workspaceId);
    if (!deleted) {
      res.status(404).json({ error: "\u0417\u0430\u043F\u0438\u0441\u044C \u043F\u0430\u043C\u044F\u0442\u0438 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430." });
      return;
    }
    res.json({ ok: true });
  });
  app.get("/api/events", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    const [events, stats, executionEngine] = await Promise.all([
      Promise.resolve(db.listEvents(user.workspaceId, 60)),
      Promise.resolve(db.getQueueStats(user.workspaceId)),
      worker.getExecutionQueue().verifyConnection()
    ]);
    res.json({
      events,
      stats,
      worker: worker.getStatus(),
      executionEngine
    });
  });
  app.post("/api/events", auth, rejectIdentitySpoofing, requireCapability("manage_automations"), async (req, res) => {
    const user = getVerifiedUser(req);
    const type = safeString(req.body?.type, 60);
    const title = safeString(req.body?.title, 200);
    if (!type || !title) {
      res.status(400).json({ error: "\u041E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B type \u0438 title \u0441\u043E\u0431\u044B\u0442\u0438\u044F." });
      return;
    }
    const enqueued = await db.enqueueEvent({
      workspaceId: user.workspaceId,
      idempotencyKey: safeString(req.body?.idempotencyKey, 160) || void 0,
      type,
      severity: ["critical", "warning", "info"].includes(safeString(req.body?.severity, 20)) ? safeString(req.body?.severity, 20) : "info",
      title,
      description: safeString(req.body?.description, 2e3),
      moduleId: safeString(req.body?.moduleId, 60) || "company",
      entityId: safeString(req.body?.entityId, 80) || null,
      responsibleEmployeeId: safeString(req.body?.responsibleEmployeeId, 80) || null,
      payload: typeof req.body?.payload === "object" && req.body?.payload ? req.body.payload : {}
    });
    if (req.body?.processNow === true) {
      await worker.tick(5);
    }
    res.status(enqueued.deduplicated ? 200 : 201).json(enqueued);
  });
  app.post("/api/events/scan", auth, rejectIdentitySpoofing, requireCapability("manage_automations"), async (req, res) => {
    const user = getVerifiedUser(req);
    const scan = await worker.runScheduledScan(user.workspaceId);
    const processed = await worker.tick(20);
    res.json({ ...scan, processed, stats: await db.getQueueStats(user.workspaceId) });
  });
  app.post("/api/events/scan-all", auth, rejectIdentitySpoofing, requireCapability("manage_integrations"), async (_req, res) => {
    const summary = await worker.runScheduledScanAll();
    const processed = await worker.tick(30);
    res.json({ ...summary, processed });
  });
  app.get("/api/workflows/runs", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    res.json({ runs: await db.listWorkflowRuns(user.workspaceId, 60) });
  });
  app.get("/api/approvals", auth, rejectIdentitySpoofing, requireCapability("read_data"), async (req, res) => {
    const user = getVerifiedUser(req);
    const status = safeString(req.query.status, 40) || void 0;
    const rows = await db.listApprovals(user.workspaceId, status);
    res.json({ approvals: rows.map(toFrontendApproval), rawApprovals: rows });
  });
  app.post("/api/approvals", auth, rejectIdentitySpoofing, requireCapability("run_ai_chat"), async (req, res) => {
    const user = getVerifiedUser(req);
    const title = safeString(req.body?.title, 200);
    const actionType = safeString(req.body?.actionType, 60);
    const moduleId = safeString(req.body?.moduleId, 60) || "company";
    if (!title || !actionType) {
      res.status(400).json({ error: "\u041E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B title \u0438 actionType." });
      return;
    }
    const sourceRaw = safeString(req.body?.source, 30);
    const source = ["chat", "workflow", "communication", "tool"].includes(sourceRaw) ? sourceRaw : "chat";
    const permRaw = safeString(req.body?.permissionLevel, 30);
    const permissionLevel = ["read", "analyze", "draft", "write", "workflow", "external_message", "sensitive"].includes(permRaw) ? permRaw : "write";
    const payload = req.body?.payload && typeof req.body.payload === "object" ? req.body.payload : {};
    const created = await db.createApproval({
      workspaceId: user.workspaceId,
      source,
      trigger: safeString(req.body?.trigger, 160) || `user:${user.email}`,
      actionType,
      permissionLevel,
      title,
      description: safeString(req.body?.description, 1e3) || title,
      reasoning: safeString(req.body?.reasoning, 1e3) || "\u0417\u0430\u043F\u0440\u043E\u0448\u0435\u043D\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u043C \u0432 Company AI.",
      moduleId,
      targetEntityId: safeString(req.body?.targetEntityId, 80) || null,
      payload
    });
    res.status(201).json({
      approval: toFrontendApproval(created),
      rawApproval: created
    });
  });
  app.post("/api/approvals/:id/decide", auth, rejectIdentitySpoofing, requireCapability("approve_actions"), async (req, res) => {
    const user = getVerifiedUser(req);
    const id = safeString(req.params.id, 80);
    const decision = safeString(req.body?.decision, 20);
    if (decision !== "approve" && decision !== "reject") {
      res.status(400).json({ error: "decision \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C approve \u0438\u043B\u0438 reject." });
      return;
    }
    const apr = await db.getApproval(id, user.workspaceId);
    if (!apr) {
      res.status(404).json({ error: "\u0417\u0430\u043F\u0440\u043E\u0441 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D." });
      return;
    }
    if (apr.status !== "pending" || apr.executedOnce) {
      res.status(409).json({
        error: `\u0417\u0430\u043F\u0440\u043E\u0441 \u0443\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D (\u0441\u0442\u0430\u0442\u0443\u0441: ${apr.status}). \u041F\u043E\u0432\u0442\u043E\u0440\u043D\u043E\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435 \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043E.`
      });
      return;
    }
    if (new Date(apr.expiresAt).getTime() < Date.now()) {
      await db.markApprovalStatus({
        id,
        workspaceId: user.workspaceId,
        expectedStatus: "pending",
        nextStatus: "expired",
        resultMessage: "\u0421\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F \u0438\u0441\u0442\u0451\u043A.",
        decidedBy: user.email
      });
      res.status(410).json({ error: "\u0421\u0440\u043E\u043A \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0437\u0430\u043F\u0440\u043E\u0441\u0430 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F \u0438\u0441\u0442\u0451\u043A." });
      return;
    }
    const recomputed = canonicalHash({
      actionType: apr.actionType,
      targetEntityId: apr.targetEntityId,
      payload: apr.payload
    });
    if (recomputed !== apr.payloadHash) {
      res.status(409).json({ error: "\u0425\u044D\u0448 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u043E\u0432 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u0435\u0442 \u2014 \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u043D\u043E\u0432\u043E\u0435 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u0435." });
      return;
    }
    if (decision === "reject") {
      const marked = await db.markApprovalStatus({
        id,
        workspaceId: user.workspaceId,
        expectedStatus: "pending",
        nextStatus: "rejected",
        resultMessage: "\u041E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u043C.",
        decidedBy: user.email
      });
      if (!marked) {
        res.status(409).json({ error: "\u0417\u0430\u043F\u0440\u043E\u0441 \u0443\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D \u043F\u0430\u0440\u0430\u043B\u043B\u0435\u043B\u044C\u043D\u043E." });
        return;
      }
      await db.appendAudit({
        workspaceId: user.workspaceId,
        actorType: "user",
        actorId: user.email,
        initiatingEvent: `approval:${apr.id}`,
        targetModule: apr.moduleId,
        targetEntityId: apr.targetEntityId,
        operation: apr.actionType,
        permissionLevel: apr.permissionLevel,
        permissionDecision: "rejected",
        approvalId: apr.id,
        payloadHash: apr.payloadHash,
        status: "denied",
        resultSummary: `\u041E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u043C: ${apr.title}.`,
        errorMessage: null
      });
      res.json({ ok: true, status: "rejected", approval: toFrontendApproval(await db.getApproval(id, user.workspaceId)) });
      return;
    }
    const claimed = await db.claimApprovalForExecution(id, user.workspaceId, user.email);
    if (!claimed) {
      res.status(409).json({ error: "\u0417\u0430\u043F\u0440\u043E\u0441 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F \u0438\u043B\u0438 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D." });
      return;
    }
    let toolName = "createTask";
    let toolArgs = {
      title: String(apr.payload.title || apr.title),
      moduleId: apr.moduleId === "tasks" ? "production" : apr.moduleId,
      assigneeId: apr.payload.assigneeId,
      priority: apr.payload.priority ?? "high",
      relatedOrderId: apr.moduleId === "orders" ? apr.targetEntityId : void 0,
      relatedClientId: apr.moduleId === "clients" ? apr.targetEntityId : void 0,
      reasoning: apr.reasoning
    };
    if (typeof apr.payload.toolName === "string" && apr.payload.args && typeof apr.payload.args === "object") {
      toolName = apr.payload.toolName;
      toolArgs = apr.payload.args;
    } else if (apr.actionType === "draft_reply" && apr.payload.conversationId && apr.payload.draftReply) {
      toolName = "sendCustomerMessage";
      toolArgs = {
        conversationId: String(apr.payload.conversationId),
        text: String(apr.payload.draftReply)
      };
    } else if (apr.actionType === "update_deal_stage" && apr.targetEntityId && apr.payload.value) {
      toolName = "updateDealStage";
      toolArgs = { dealId: apr.targetEntityId, stage: String(apr.payload.value), reasoning: apr.reasoning };
    } else if (apr.actionType === "update_order_status" && apr.targetEntityId && apr.payload.value) {
      toolName = "updateOrderStatus";
      toolArgs = { orderId: apr.targetEntityId, status: String(apr.payload.value), reasoning: apr.reasoning };
    } else if (apr.actionType === "flag_risk") {
      toolName = "flagBusinessRisk";
      toolArgs = {
        title: apr.title,
        moduleId: apr.moduleId,
        targetEntityId: apr.targetEntityId ?? void 0,
        reasoning: apr.reasoning
      };
    }
    try {
      const exec = await agentToolRegistry.execute({
        db,
        name: toolName,
        args: toolArgs,
        idempotencyKey: `approval-exec:${apr.id}`,
        actor: {
          type: "user",
          id: user.email,
          role: user.role,
          bypassApproval: true,
          approvalId: apr.id
        },
        workspaceId: user.workspaceId
      });
      const finalStatus = exec.ok ? "completed" : exec.status === "denied" ? "failed" : "requires_manual_recovery";
      const summary = String(
        exec.result.summary || exec.result.message || (exec.ok ? "\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0443\u0441\u043F\u0435\u0448\u043D\u043E \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u043E." : exec.result.error || "\u0421\u0431\u043E\u0439 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u044F \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u0430.")
      );
      await db.finalizeApprovalExecution({
        id,
        workspaceId: user.workspaceId,
        finalStatus,
        resultMessage: summary
      });
      res.status(exec.ok ? 200 : 422).json({
        ok: exec.ok,
        status: finalStatus,
        result: exec.result,
        approval: toFrontendApproval(await db.getApproval(id, user.workspaceId)),
        workspace: await db.getWorkspace(user.workspaceId)
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "\u041D\u0435\u043E\u0436\u0438\u0434\u0430\u043D\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430 \u043F\u0440\u0438 \u0432\u044B\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0438 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u043D\u043E\u0433\u043E \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F.";
      await db.finalizeApprovalExecution({
        id,
        workspaceId: user.workspaceId,
        finalStatus: "requires_manual_recovery",
        resultMessage: errMsg
      });
      res.status(500).json({
        ok: false,
        status: "requires_manual_recovery",
        error: errMsg,
        approval: toFrontendApproval(await db.getApproval(id, user.workspaceId))
      });
    }
  });
  app.post("/api/approvals/:id/recover", auth, rejectIdentitySpoofing, requireCapability("execute_sensitive"), async (req, res) => {
    const user = getVerifiedUser(req);
    const id = safeString(req.params.id, 80);
    const resolution = safeString(req.body?.resolution, 30);
    const note = safeString(req.body?.note, 600);
    if (resolution !== "completed" && resolution !== "rejected" || !note) {
      res.status(400).json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 resolution (completed | rejected) \u0438 \u043A\u043E\u043C\u043C\u0435\u043D\u0442\u0430\u0440\u0438\u0439 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F." });
      return;
    }
    const ok = await db.resolveManualRecovery({
      id,
      workspaceId: user.workspaceId,
      resolution,
      note,
      resolvedBy: user.email
    });
    if (!ok) {
      res.status(409).json({ error: "\u0417\u0430\u043F\u0440\u043E\u0441 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0438\u043B\u0438 \u043D\u0435 \u043D\u0430\u0445\u043E\u0434\u0438\u0442\u0441\u044F \u0432 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0438 failed / requires_manual_recovery." });
      return;
    }
    await db.appendAudit({
      workspaceId: user.workspaceId,
      actorType: "user",
      actorId: user.email,
      initiatingEvent: `approval_recovery:${id}`,
      targetModule: "company",
      targetEntityId: id,
      operation: "recover_approval",
      permissionLevel: "sensitive",
      permissionDecision: "approved",
      approvalId: id,
      payloadHash: canonicalHash({ id, resolution, note }),
      status: "ok",
      resultSummary: `\u0420\u0443\u0447\u043D\u043E\u0435 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435 \u043E\u0434\u043E\u0431\u0440\u0435\u043D\u0438\u044F ${id} \u2192 ${resolution}: ${note}`,
      errorMessage: null
    });
    res.json({
      ok: true,
      approval: toFrontendApproval(await db.getApproval(id, user.workspaceId))
    });
  });
  app.get("/api/audit", auth, rejectIdentitySpoofing, requireCapability("view_audit"), async (req, res) => {
    const user = getVerifiedUser(req);
    const limit = Number(req.query.limit || 100);
    res.json({ entries: await db.listAudit(user.workspaceId, Number.isFinite(limit) ? limit : 100) });
  });
  app.get("/api/tools", auth, rejectIdentitySpoofing, requireCapability("read_data"), (_req, res) => {
    res.json({ tools: agentToolRegistry.list() });
  });
  app.post("/api/tools/execute", auth, rejectIdentitySpoofing, requireCapability("write_records"), async (req, res) => {
    const user = getVerifiedUser(req);
    const name = safeString(req.body?.name, 80);
    const args = req.body?.args && typeof req.body.args === "object" ? req.body.args : {};
    const idemKey = safeString(req.body?.idempotencyKey, 160) || void 0;
    const outcome = await agentToolRegistry.execute({
      db,
      name,
      args,
      idempotencyKey: idemKey,
      workspaceId: user.workspaceId,
      actor: {
        type: "agent",
        id: `direct:${user.email}`,
        role: user.role
      }
    });
    res.status(outcome.status === "denied" ? 403 : outcome.ok ? 200 : 400).json(outcome);
  });
  app.post("/api/ai/chat", auth, rejectIdentitySpoofing, requireCapability("run_ai_chat"), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: "Gemini API \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0435\u0440\u0435\u043C\u0435\u043D\u043D\u0443\u044E \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u044F GEMINI_API_KEY \u0432 Settings > Secrets.",
        code: "AI_NOT_CONFIGURED"
      });
      return;
    }
    const question = safeString(req.body?.question, 2e3);
    if (!question) {
      res.status(400).json({ error: "\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0432\u043E\u043F\u0440\u043E\u0441 \u0434\u043B\u044F Company AI." });
      return;
    }
    const user = getVerifiedUser(req);
    const historyRaw = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
    const history = historyRaw.map((h) => ({
      role: String(h.role || "user"),
      content: safeString(h.content, 400)
    }));
    try {
      const result = await runCompanyAiOrchestrator({
        ai,
        db,
        workspaceId: user.workspaceId,
        actorId: user.email,
        actorRole: user.role,
        question,
        history,
        modelName: MODEL_NAME,
        timeoutMs: AI_TIMEOUT_MS
      });
      res.json({
        ...result,
        insights: [],
        references: [],
        proposedActions: []
      });
    } catch (err) {
      const status = extractHttpStatus(err);
      const message = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F \u043A Gemini API.";
      res.status(status).json({ error: message, code: "AI_REQUEST_FAILED", executedTools: [] });
    }
  });
  app.post("/api/ai/draft-reply", auth, rejectIdentitySpoofing, requireCapability("run_ai_chat"), async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: "Gemini API \u043D\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0435\u0440\u0435\u043C\u0435\u043D\u043D\u0443\u044E \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u044F GEMINI_API_KEY \u0432 Settings > Secrets.",
        code: "AI_NOT_CONFIGURED"
      });
      return;
    }
    const user = getVerifiedUser(req);
    const clientId = safeString(req.body?.clientId, 80);
    const incomingMessage = safeString(req.body?.message, 2e3);
    if (!incomingMessage) {
      res.status(400).json({ error: "\u0422\u0435\u043A\u0441\u0442 \u0432\u0445\u043E\u0434\u044F\u0449\u0435\u0433\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u043F\u0443\u0441\u0442." });
      return;
    }
    const historyExec = clientId ? await agentToolRegistry.execute({
      db,
      name: "getCustomerHistory",
      args: { clientId },
      workspaceId: user.workspaceId,
      actor: { type: "agent", id: `draft-reply:${user.email}`, role: user.role }
    }) : { result: {} };
    const knowledge = await db.retrieveRelevantMemory(incomingMessage, user.workspaceId, 5);
    const deterministic = classifyTextDeterministic(incomingMessage);
    try {
      const interaction = await withTimeout3(
        ai.interactions.create({
          model: MODEL_NAME,
          input: JSON.stringify({
            customerHistory: historyExec.result,
            companyKnowledge: knowledge.map((k) => ({ title: k.title, content: k.content, verification: k.verification })),
            deterministicClassification: deterministic,
            incomingMessage
          }).slice(0, 35e3),
          system_instruction: "\u041F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u044C \u043F\u0440\u043E\u0444\u0435\u0441\u0441\u0438\u043E\u043D\u0430\u043B\u044C\u043D\u044B\u0439 \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A \u043E\u0442\u0432\u0435\u0442\u0430 \u043A\u043B\u0438\u0435\u043D\u0442\u0443 \u0441\u0442\u0440\u043E\u0433\u043E \u043F\u043E \u0444\u0430\u043A\u0442\u0430\u043C \u0411\u0414 \u0438 \u0431\u0430\u0437\u0435 \u0437\u043D\u0430\u043D\u0438\u0439 \u043A\u043E\u043C\u043F\u0430\u043D\u0438\u0438. \u0415\u0441\u043B\u0438 \u0436\u0430\u043B\u043E\u0431\u0430, \u0441\u043F\u043E\u0440, \u0441\u043A\u0438\u0434\u043A\u0430 \u0438\u043B\u0438 \u043D\u0435\u0445\u0432\u0430\u0442\u043A\u0430 \u0434\u0430\u043D\u043D\u044B\u0445 \u2014 \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u0438 shouldEscalate: true. \u041D\u0435 \u0443\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0439, \u0447\u0442\u043E \u043F\u0438\u0441\u044C\u043C\u043E \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E.",
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: DRAFT_RESPONSE_SCHEMA
          },
          generation_config: { thinking_level: "low" },
          store: false
        }),
        AI_TIMEOUT_MS,
        "Gemini draft-reply"
      );
      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: "\u041C\u043E\u0434\u0435\u043B\u044C \u0432\u0435\u0440\u043D\u0443\u043B\u0430 \u043F\u0443\u0441\u0442\u043E\u0439 \u043E\u0442\u0432\u0435\u0442." });
        return;
      }
      const parsed = JSON.parse(stripJsonFence2(rawText));
      res.json({
        model: MODEL_NAME,
        ...parsed,
        shouldEscalate: Boolean(parsed.shouldEscalate || deterministic.shouldEscalate)
      });
    } catch (err) {
      const status = extractHttpStatus(err);
      const message = err instanceof Error ? err.message : "\u041E\u0448\u0438\u0431\u043A\u0430 \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u043A\u0438 \u0447\u0435\u0440\u043D\u043E\u0432\u0438\u043A\u0430.";
      res.status(status).json({ error: message, code: "AI_REQUEST_FAILED" });
    }
  });
  return { app, db, worker };
}
async function startServer() {
  assertProductionStorageConfigured();
  const storageEnv = inspectStorageEnvironment();
  const engine = getExecutionEngineStatus();
  if (IS_PROD && engine.warning) {
    logJson("warn", "execution_engine_warning", { message: engine.warning });
  }
  if (!getGeminiClient()) {
    logJson("warn", "ai_not_configured", { message: "GEMINI_API_KEY is not set; AI endpoints will return 503." });
  }
  const pgConfig = buildCloudSqlPoolConfig();
  let storage;
  if (pgConfig) {
    const pgStorage = new PostgresCompanyStorage({ config: pgConfig });
    await pgStorage.init();
    storage = pgStorage;
  } else {
    storage = new CompanyDatabase();
  }
  const { app, db, worker } = createApp({ db: storage });
  if (!IS_PROD) {
    process.env.DISABLE_HMR = "true";
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa"
    });
    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest("/@vite/client");
        if (!transformed) {
          next();
          return;
        }
        const patched = transformed.code.replace(
          "transport.connect(createHMRHandler(handleMessage));",
          "/* HMR WebSocket disabled in AI Studio preview */"
        );
        res.type("application/javascript").send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path3.resolve(__dirname, "dist");
    if (fs3.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path3.join(distPath, "index.html"));
      });
    }
  }
  worker.start();
  const server = app.listen(PORT, "0.0.0.0", () => {
    logJson("info", "server_started", {
      port: PORT,
      storageMode: storageEnv.mode,
      executionEngineMode: engine.mode,
      nodeVersion: process.version
    });
  });
  const shutdown = (signal) => {
    logJson("info", "server_shutdown_start", { signal });
    worker.stop();
    const forceTimer = setTimeout(() => process.exit(1), 1e4);
    forceTimer.unref();
    server.close(() => {
      void Promise.resolve(db.close()).finally(() => {
        logJson("info", "server_shutdown_complete", { signal });
        process.exit(0);
      });
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
var isDirectEntry = process.argv[1] && path3.resolve(process.argv[1]) === __filename;
if (isDirectEntry) {
  startServer().catch((err) => {
    logJson("error", "server_start_failed", { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  });
}
export {
  createApp
};
