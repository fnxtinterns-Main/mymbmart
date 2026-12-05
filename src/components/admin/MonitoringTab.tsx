'use client';

import React, { useEffect, useState } from 'react';
import { Activity, RefreshCw, ExternalLink, CheckCircle2, AlertTriangle } from 'lucide-react';

interface HealthData {
  status: 'HEALTHY' | 'DEGRADED';
  version: string;
  commitSha: string;
  environment: string;
  memoryUsageMb: number;
  timestamp: string;
  uptimeSeconds: number;
  checks: {
    database: { status: string; latencyMs: number | null; connectionPool?: string };
    redis: { status: string; latencyMs: number | null };
    email: { status: string };
  };
}

function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export default function MonitoringTab() {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHealth = async () => {
    setLoading(true);
    setError(null);
    const start = performance.now();
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      setLatencyMs(Math.round(performance.now() - start));
      const data = await res.json();
      setHealth(data);
      if (!res.ok) {
        setError(`Health endpoint returned HTTP ${res.status} (${data?.status || 'DEGRADED'})`);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to reach /api/health');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  const isHealthy = health?.status === 'HEALTHY';
  const db = health?.checks?.database;
  const redis = health?.checks?.redis;
  const email = health?.checks?.email;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">CI/CD & System Monitoring</h2>
            <p className="text-xs text-slate-500">
              Live `/api/health` probe · Env: {health?.environment || '—'} · Commit: {health?.commitSha || '—'}
            </p>
          </div>
        </div>
        <div className="flex items-center space-x-3">
          <button
            onClick={fetchHealth}
            disabled={loading}
            className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Checking...' : 'Refresh Health'}</span>
          </button>
          <a
            href="https://github.com/fnxtinterns-Main/mymbmart/actions"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
          >
            <span>GitHub Actions</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center space-x-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase">App Status</div>
          <div className="mt-2 flex items-center space-x-2">
            {loading && !health ? (
              <RefreshCw className="w-5 h-5 text-slate-400 animate-spin" />
            ) : isHealthy ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-red-600" />
            )}
            <span className={`text-xl font-bold ${isHealthy ? 'text-emerald-700' : 'text-slate-900'}`}>
              {health?.status || (loading ? 'Checking...' : 'UNREACHABLE')}
            </span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase">API Latency</div>
          <div className="mt-2 text-xl font-bold text-slate-900">
            {latencyMs !== null ? `${latencyMs} ms` : '—'}
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase">PostgreSQL Database</div>
          <div className="mt-2 flex items-center space-x-2">
            {db?.status === 'UP' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-500" />
            )}
            <span className="text-xl font-bold text-slate-900">
              {db ? `${db.status}${db.latencyMs !== null ? ` (${db.latencyMs} ms)` : ''}` : '—'}
            </span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase">Server Uptime</div>
          <div className="mt-2 text-xl font-bold text-slate-900">
            {typeof health?.uptimeSeconds === 'number' ? formatUptime(health.uptimeSeconds) : '—'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase">Redis Cache</div>
          <div className="mt-2 flex items-center space-x-2">
            {redis?.status === 'UP' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            )}
            <span className="text-base font-bold text-slate-900">
              {redis ? `${redis.status}${redis.latencyMs !== null ? ` (${redis.latencyMs} ms)` : ''}` : '—'}
            </span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase">Memory (RSS)</div>
          <div className="mt-2 text-base font-bold text-slate-900">
            {typeof health?.memoryUsageMb === 'number' ? `${health.memoryUsageMb} MB` : '—'}
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div className="text-xs font-semibold text-slate-500 uppercase">Email Service & Last Probe</div>
          <div className="mt-2 text-sm font-bold text-slate-900">
            {email?.status || '—'} · {health?.timestamp ? new Date(health.timestamp).toLocaleTimeString() : '—'}
          </div>
        </div>
      </div>
    </div>
  );
}
