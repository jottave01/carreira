import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  Clock,
  Database,
  Download,
  Eye,
  FastForward,
  FolderOpen,
  Gauge,
  LogOut,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCareer } from '../../store/CareerContext';
import { triggerCloudBackupOnline } from '../../online/onlineActions';
import { useEffectiveClockNow } from '../../online/useServerClock';
import { isOnlineMode } from '../../services/supabaseClient';
import { MotionSheetModal } from '../../motion/components';
import { CalibrationReport, runCalibrationSimulation } from '../../engine/calibration';
import { SUPABASE_MIGRATION_BLUEPRINT } from '../../services/dataRepository';
import { formatBRL } from '../../design/tokens';
import { formatDateTimeBRT, formatTimeBRT } from '../../engine/schedule';
import {
  FREE_LIMITS,
  PROJECT_TARGETS,
  formatBytesCompact,
  getUsageSnapshot,
  refreshUsageSnapshot,
  resetUsageMeter,
  setEconomyModeOverride,
  subscribeUsageMeter,
} from '../../online/usageMeter';

type AdminTab = 'relogio' | 'carreiras' | 'dados' | 'calibracao' | 'logs' | 'supabase' | 'consumo';

const AdminClockText: React.FC<{ fallbackMs: number }> = ({ fallbackMs }) => {
  const effectiveMs = useEffectiveClockNow(fallbackMs);
  return <>{formatDateTimeBRT(effectiveMs)}</>;
};

export const AdminPanelModal: React.FC = () => {
  const {
    state,
    showAdminModal,
    setShowAdminModal,
    savedCareers,
    exitCareerToMenu,
    loadSavedCareerById,
    deleteSavedCareer,
    toggleClockPause,
    setClockSpeed,
    advanceClockByMs,
    toggleObserverMode,
    startNextRoundLive,
    simulateRoundInstantly,
    resetCurrentRound,
    adminUpdatePlayer,
    adminUpdateClub,
    adminRecalculateAll,
    adminImportJson,
    adminExportJson,
    pushToast,
  } = useCareer();

  const [tab, setTab] = useState<AdminTab>('relogio');
  const [customHours, setCustomHours] = useState<string>('2');
  const [selectedClubId, setSelectedClubId] = useState(state.clubs[0]?.id ?? 'flamengo');
  const [importText, setImportText] = useState('');
  const [calReport, setCalReport] = useState<CalibrationReport | null>(null);
  const [calRunning, setCalRunning] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const usage = useSyncExternalStore(subscribeUsageMeter, () => getUsageSnapshot(), () => getUsageSnapshot());
  const isAdmin = state.participants.find((p) => p.id === state.currentUserId)?.isAdmin ?? true;

  useEffect(() => {
    if (!showAdminModal || tab !== 'consumo') return;
    refreshUsageSnapshot();
    const id = window.setInterval(() => {
      refreshUsageSnapshot();
    }, 5000);
    return () => window.clearInterval(id);
  }, [showAdminModal, tab]);

  const selectedClub = state.clubs.find((c) => c.id === selectedClubId) ?? state.clubs[0];
  const selectedClubPlayers = state.players.filter((p) => p.clubeId === selectedClub?.id).slice(0, 12);
  const nextScheduledFixture =
    state.rodadaAtual < 38
      ? state.fixtures.find((f) => f.rodada === state.rodadaAtual + 1)
      : undefined;

  const handleDownloadJson = () => {
    const data = adminExportJson();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brasileirao_2026_${state.config.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ titulo: 'JSON exportado', tipo: 'sucesso' });
  };

  const handleDownloadBackupJson = async () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const data = adminExportJson();
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_brasileirao_${state.config.id}_${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);

    if (isOnlineMode()) {
      try {
        await triggerCloudBackupOnline(state.config.id);
        pushToast({
          titulo: 'Backup JSON baixado e salvo na nuvem!',
          tipo: 'sucesso',
        });
        return;
      } catch {
        // Local JSON download still succeeded
      }
    }
    pushToast({ titulo: 'Backup JSON baixado', tipo: 'sucesso' });
  };

  const handleDownloadCsv = () => {
    const header = 'id,nome,clube,posicao,idade,overall,potencial,valor_brl,salario_brl,verificar';
    const rows = state.players.map(
      (p) =>
        `${p.id},"${p.nome}","${p.clubeAtualNome ?? ''}",${p.posicao},${p.idade},${p.overall},${p.potencial},${p.valorMercado},${p.salarioMensal},${p.dadosAVerificar ? 'sim' : 'nao'}`
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `elenco_serie_a_2026.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ titulo: 'CSV de jogadores exportado', tipo: 'sucesso' });
  };

  const handleRunCalibration = (count: number) => {
    setCalRunning(true);
    setTimeout(() => {
      const report = runCalibrationSimulation(state.clubs, state.players, count);
      setCalReport(report);
      setCalRunning(false);
    }, 30);
  };

  return (
    <MotionSheetModal
      open={showAdminModal}
      onClose={() => setShowAdminModal(false)}
      title="Painel do Administrador"
      subtitle="Relógio oficial · Teste acelerado · Dados · Calibração 10k · Supabase"
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Subtabs */}
        <div className="flex flex-wrap items-center gap-1.5 pb-1">
          {(
            [
              { id: 'relogio', label: 'Relógio & Rodada' },
              { id: 'carreiras', label: `Carreiras (${savedCareers.length})` },
              { id: 'dados', label: 'Dados (JSON/CSV)' },
              { id: 'calibracao', label: 'Calibração 10k' },
              { id: 'logs', label: `Logs (${state.adminLogs.length})` },
              { id: 'supabase', label: 'Migração Supabase' },
              ...(isAdmin ? ([{ id: 'consumo', label: 'Consumo' }] as const) : []),
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-[var(--club-primary)] text-[var(--club-contrast)]'
                  : 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 1B. CARREIRAS CRIADAS & SAIR DA CARREIRA */}
        {tab === 'carreiras' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Carreira em Andamento
                </p>
                <p className="font-display text-xl font-extrabold truncate">{state.config.nome}</p>
                <p className="text-xs text-[var(--ink-secondary)] font-tabular">
                  Temporada {state.temporadaAtual} · Rodada {state.rodadaAtual}/38 · Horários fixos:{' '}
                  <strong>{state.config.horarioRodada1}</strong> e <strong>{state.config.horarioRodada2}</strong> (BRT)
                </p>
              </div>
              <button
                type="button"
                data-testid="admin-exit-career-btn"
                onClick={exitCareerToMenu}
                className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow shrink-0"
              >
                <LogOut className="w-4 h-4" />
                <span>Sair da Carreira</span>
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-lg font-bold">
                  Carreiras Criadas ({savedCareers.length})
                </h3>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  Exclua carreiras inativas ou alterne entre ligas
                </span>
              </div>

              {savedCareers.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-[var(--border-hairline)] text-center text-xs text-[var(--ink-muted)]">
                  Nenhuma carreira salva encontrada ainda.
                </div>
              ) : (
                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
                  {savedCareers.map((c) => {
                    const isCurrent = c.id === state.config.id;
                    const isConfirming = confirmDeleteId === c.id;
                    return (
                      <div
                        key={c.id}
                        data-testid={`admin-career-item-${c.id}`}
                        className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                          isCurrent
                            ? 'bg-emerald-500/10 border-emerald-600/40'
                            : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <p className="font-bold text-sm truncate">{c.nome}</p>
                            {isCurrent && (
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-700 text-white shrink-0">
                                Em jogo
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--ink-secondary)] font-tabular mt-0.5">
                            {c.clubName ? `${c.clubName} · ` : ''}Temp. {c.temporada} · Rod. {c.rodada}/38
                            {c.horarioRodada1 && c.horarioRodada2
                              ? ` · Jogos ${c.horarioRodada1} / ${c.horarioRodada2}`
                              : ''}
                          </p>
                          <p className="text-[10px] text-[var(--ink-muted)] mt-0.5">
                            Salva em {formatDateTimeBRT(c.updatedAt)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isCurrent && (
                            <button
                              type="button"
                              onClick={() => loadSavedCareerById(c.id)}
                              className="min-h-[36px] px-3 rounded-lg bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center gap-1"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              <span>Abrir</span>
                            </button>
                          )}

                          {!isCurrent && !isConfirming && (
                            <button
                              type="button"
                              aria-label={`Excluir carreira ${c.nome}`}
                              onClick={() => setConfirmDeleteId(c.id)}
                              className="min-h-[36px] px-2.5 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Excluir</span>
                            </button>
                          )}

                          {!isCurrent && isConfirming && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteSavedCareer(c.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="min-h-[36px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[36px] px-2.5 rounded-lg bg-[var(--surface-subtle)] text-xs font-semibold"
                              >
                                Cancelar
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 1. RELÓGIO & TESTE ACELERADO */}
        {tab === 'relogio' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[var(--ink-muted)]">Relógio Oficial da Carreira (Brasília · BRT)</p>
                <p className="font-tabular text-xl font-extrabold mt-0.5">
                  <AdminClockText fallbackMs={state.clockNowMs} />
                </p>
                <p className="text-[11px] text-[var(--ink-secondary)]">
                  Status: Hora Local de Brasília (UTC-3 · Contínuo)
                </p>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
                Avanço de Horas Liberado (Teste)
              </span>
            </div>

            {state.phase === 'active' ? (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-extrabold text-[var(--ink-primary)]">
                    Avanço de Horas para Testes
                  </p>
                  <p className="text-[11px] text-[var(--ink-secondary)] leading-relaxed">
                    Avance o relógio oficial em horas para chegar rapidamente ao horário da próxima partida ao vivo e testar o novo campo 2D.
                  </p>
                  {nextScheduledFixture && !state.activeMatchFixtureId && (
                    <p className="text-[11px] font-semibold text-[var(--club-primary)] font-tabular">
                      Próxima rodada (R{nextScheduledFixture.rodada}): {formatDateTimeBRT(nextScheduledFixture.scheduledAt)}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {[1, 3, 6, 12, 24].map((h) => (
                    <button
                      key={h}
                      type="button"
                      data-testid={`admin-advance-${h}h-btn`}
                      onClick={() => advanceClockByMs(h * 3600_000)}
                      className="min-h-[40px] px-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] hover:border-[var(--club-primary)] text-xs font-bold font-tabular inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <Clock className="w-3.5 h-3.5 text-[var(--club-primary)]" />
                      <span>+{h}h</span>
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number(customHours);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      advanceClockByMs(Math.min(168, parsed) * 3600_000);
                    }
                  }}
                  className="flex flex-wrap items-center gap-2 pt-1"
                >
                  <label
                    htmlFor="admin-custom-hours-input"
                    className="text-xs font-semibold text-[var(--ink-secondary)]"
                  >
                    Horas personalizadas:
                  </label>
                  <input
                    id="admin-custom-hours-input"
                    type="number"
                    min={1}
                    max={168}
                    step={1}
                    value={customHours}
                    onChange={(e) => setCustomHours(e.target.value)}
                    data-testid="admin-custom-hours-input"
                    className="w-20 min-h-[38px] px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-card)] text-xs font-bold font-tabular text-[var(--ink-primary)]"
                  />
                  <button
                    type="submit"
                    data-testid="admin-advance-custom-hours-btn"
                    className="min-h-[38px] px-4 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    <span>Avançar {Number(customHours) > 0 ? `${Math.min(168, Number(customHours))}h` : 'Horas'}</span>
                  </button>
                </form>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[var(--ink-secondary)]">Modo de Teste Acelerado (Multiplicador)</p>
                  <div className="grid grid-cols-4 gap-2">
                    {[1, 60, 600, 3600].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setClockSpeed(m)}
                        className={`min-h-[40px] rounded-xl font-tabular text-xs font-bold border ${
                          state.clockSpeedMultiplier === m
                            ? 'bg-[var(--club-primary)] text-[var(--club-contrast)] border-[var(--club-primary)]'
                            : 'border-[var(--border-hairline)]'
                        }`}
                      >
                        {m}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold text-[var(--ink-secondary)]">Saltos Rápidos no Relógio</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button type="button" onClick={() => advanceClockByMs(3600_000)} className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] text-xs font-semibold inline-flex items-center justify-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> +1 hora
                    </button>
                    <button type="button" onClick={() => advanceClockByMs(5 * 3600_000)} className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] text-xs font-semibold">
                      +5h (Leilões)
                    </button>
                    <button type="button" onClick={() => advanceClockByMs(24 * 3600_000)} className="min-h-[40px] rounded-xl border border-[var(--border-hairline)] text-xs font-semibold">
                      +24h (Janela)
                    </button>
                    <button type="button" onClick={() => { simulateRoundInstantly(); }} className="min-h-[40px] rounded-xl bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1">
                      <FastForward className="w-3.5 h-3.5" /> Simular Rodada
                    </button>
                  </div>
                </div>
              </>
            )}

            <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={toggleObserverMode}
                className={`min-h-[42px] px-4 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                  state.observerMode ? 'bg-amber-400 text-[#111814] border-amber-500' : 'border-[var(--border-hairline)]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{state.observerMode ? 'Observador: ON' : 'Modo Observador'}</span>
              </button>
            </div>
          </div>
        )}

        {/* 2. DADOS: IMPORTAR/EXPORTAR + EDITOR DE CLUBE/JOGADOR */}
        {tab === 'dados' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleDownloadJson} className="min-h-[40px] px-3.5 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center gap-1.5">
                <Download className="w-4 h-4" /> Exportar JSON Carreira
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleDownloadBackupJson();
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" /> Baixar backup JSON
              </button>
              <button type="button" onClick={handleDownloadCsv} className="min-h-[40px] px-3.5 rounded-xl border border-[var(--border-hairline)] text-xs font-semibold inline-flex items-center gap-1.5">
                <Download className="w-4 h-4" /> Exportar CSV Jogadores
              </button>
              <button type="button" onClick={adminRecalculateAll} className="min-h-[40px] px-3.5 rounded-xl border border-[var(--border-hairline)] text-xs font-semibold inline-flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4" /> Recalcular OVR &amp; Valor
              </button>
            </div>

            {/* Inline Club & Player Editor */}
            <div className="p-4 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold">
                  Editar Clube:
                  <select
                    value={selectedClubId}
                    onChange={(e) => setSelectedClubId(e.target.value)}
                    className="ml-2 min-h-[36px] px-2.5 rounded-lg bg-[var(--surface-card)] border border-[var(--border-hairline)]"
                  >
                    {state.clubs.map((c) => (
                      <option key={c.id} value={c.id}>{c.nomeCurto}</option>
                    ))}
                  </select>
                </label>

                {selectedClub && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[var(--ink-muted)]">Caixa:</span>
                    <span className="font-tabular font-bold">{formatBRL(selectedClub.caixa, true)}</span>
                    <button
                      type="button"
                      onClick={() => adminUpdateClub(selectedClub.id, { caixa: selectedClub.caixa + 25_000_000 })}
                      className="px-2 py-1 rounded bg-emerald-700 text-white font-semibold"
                    >
                      +25M
                    </button>
                  </div>
                )}
              </div>

              <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-hairline)] text-xs">
                {selectedClubPlayers.map((p) => (
                  <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="truncate">
                      <strong>{p.nome}</strong> ({p.posicao}, {p.idade}a)
                    </span>
                    <div className="flex items-center gap-1.5 font-tabular shrink-0">
                      <button
                        type="button"
                        onClick={() => adminUpdatePlayer(p.id, { overall: Math.max(50, p.overall - 1) })}
                        className="w-7 h-7 rounded bg-[var(--surface-subtle)] font-bold"
                      >
                        -
                      </button>
                      <span className="w-7 text-center font-extrabold">{p.overall}</span>
                      <button
                        type="button"
                        onClick={() => adminUpdatePlayer(p.id, { overall: Math.min(95, p.overall + 1) })}
                        className="w-7 h-7 rounded bg-[var(--surface-subtle)] font-bold"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Import JSON */}
            <div className="space-y-2">
              <label className="text-xs font-bold block">Importar JSON de Carreira</label>
              <textarea
                rows={3}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Cole aqui o JSON exportado..."
                className="w-full p-2.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-xs font-tabular"
              />
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={() => {
                  const res = adminImportJson(importText);
                  pushToast({ titulo: res.ok ? 'Importado!' : 'Erro na importação', mensagem: res.message, tipo: res.ok ? 'sucesso' : 'erro' });
                  if (res.ok) setImportText('');
                }}
                className="min-h-[40px] px-4 rounded-xl border border-[var(--border-hairline)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
              >
                <Upload className="w-4 h-4" /> Importar JSON
              </button>
            </div>
          </div>
        )}

        {/* 3. SCRIPT DE CALIBRAÇÃO (10.000 PARTIDAS) */}
        {tab === 'calibracao' && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
              Executa o motor de partida determinístico em massa e compara médias simuladas contra os números históricos oficiais do Brasileirão Série A.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={calRunning}
                onClick={() => handleRunCalibration(10_000)}
                className="min-h-[44px] px-5 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Activity className="w-4 h-4" />
                <span>{calRunning ? 'Simulando 10.000 jogos...' : 'Rodar Calibração (10.000 Partidas)'}</span>
              </button>
              <button
                type="button"
                disabled={calRunning}
                onClick={() => handleRunCalibration(2_000)}
                className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] text-xs font-semibold"
              >
                Teste Rápido (2.000)
              </button>
            </div>

            {calReport && (
              <div className="rounded-xl border border-[var(--border-hairline)] overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-[var(--surface-subtle)] flex justify-between font-tabular font-bold">
                  <span>{calReport.totalMatches.toLocaleString('pt-BR')} jogos simulados</span>
                  <span>Tempo: {calReport.durationMs} ms</span>
                </div>
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[var(--ink-muted)]">
                      <th className="py-2 px-3 text-left">Métrica</th>
                      <th className="py-2 px-3 text-right">Motor 2026</th>
                      <th className="py-2 px-3 text-right">Real Brasileirão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] font-tabular">
                    {(
                      [
                        ['Gols / jogo', calReport.simulated.goalsPerMatch, calReport.brasileiraoRealBenchmarks.goalsPerMatch],
                        ['Vitória Mandante (%)', `${calReport.simulated.homeWinPct}%`, `${calReport.brasileiraoRealBenchmarks.homeWinPct}%`],
                        ['Empates (%)', `${calReport.simulated.drawPct}%`, `${calReport.brasileiraoRealBenchmarks.drawPct}%`],
                        ['Vitória Visitante (%)', `${calReport.simulated.awayWinPct}%`, `${calReport.brasileiraoRealBenchmarks.awayWinPct}%`],
                        ['Finalizações / jogo', calReport.simulated.shotsPerMatch, calReport.brasileiraoRealBenchmarks.shotsPerMatch],
                        ['Faltas / jogo', calReport.simulated.foulsPerMatch, calReport.brasileiraoRealBenchmarks.foulsPerMatch],
                        ['Amarelos / jogo', calReport.simulated.yellowsPerMatch, calReport.brasileiraoRealBenchmarks.yellowsPerMatch],
                        ['Vermelhos / jogo', calReport.simulated.redsPerMatch, calReport.brasileiraoRealBenchmarks.redsPerMatch],
                        ['Escanteios / jogo', calReport.simulated.cornersPerMatch, calReport.brasileiraoRealBenchmarks.cornersPerMatch],
                      ] as const
                    ).map(([label, sim, real]) => (
                      <tr key={label}>
                        <td className="py-2 px-3 font-sans font-medium">{label}</td>
                        <td className="py-2 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400">{sim}</td>
                        <td className="py-2 px-3 text-right text-[var(--ink-muted)]">{real}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 4. LOGS */}
        {tab === 'logs' && (
          <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-hairline)] text-xs">
            {state.adminLogs.map((l) => (
              <div key={l.id} className="py-2.5 flex justify-between gap-3">
                <div>
                  <p className="font-bold">{l.acao} · <span className="font-normal text-[var(--ink-muted)]">{l.ator}</span></p>
                  <p className="text-[var(--ink-secondary)]">{l.detalhe}</p>
                </div>
                <span className="font-tabular text-[11px] text-[var(--ink-muted)] shrink-0">
                  {formatTimeBRT(l.timestamp, true)} BRT
                </span>
              </div>
            ))}
          </div>
        )}

        {/* 5. ROADMAP SUPABASE */}
        {tab === 'supabase' && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-emerald-950/5 dark:bg-emerald-500/10 border border-emerald-700/20">
              <p className="font-bold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5">
                <Database className="w-4 h-4" />
                Arquitetura Desacoplada Pronta para Supabase
              </p>
              <p className="mt-1 text-[var(--ink-secondary)]">
                Todas as telas usam <code>IDataRepository</code> e <code>IRealtimeService</code>. Na Fase 2, basta trocar os adaptadores locais pelas tabelas, canais Realtime e Auth abaixo sem refazer nenhuma tela.
              </p>
            </div>

            <div>
              <h3 className="font-display text-lg font-bold mb-1.5">Tabelas PostgreSQL</h3>
              <div className="space-y-1.5">
                {SUPABASE_MIGRATION_BLUEPRINT.tables.map((t) => (
                  <div key={t.name} className="p-2 rounded-lg bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                    <span className="font-tabular font-bold text-emerald-700 dark:text-emerald-400">{t.name}</span>
                    <span className="block text-[11px] text-[var(--ink-muted)] mt-0.5 font-tabular">{t.columns}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="font-display text-lg font-bold mb-1">Realtime Channels &amp; Auth/RLS</h3>
              <ul className="list-disc pl-4 space-y-1 text-[var(--ink-secondary)]">
                {SUPABASE_MIGRATION_BLUEPRINT.realtimeChannels.map((c) => <li key={c}>{c}</li>)}
                {SUPABASE_MIGRATION_BLUEPRINT.authAndSecurity.map((s) => <li key={s}>{s}</li>)}
              </ul>
            </div>
          </div>
        )}

        {/* 6. CONSUMO & ORÇAMENTO SUPABASE FREE (Admin Only) */}
        {tab === 'consumo' && isAdmin && (
          <div className="space-y-4 text-xs" data-testid="admin-consumo-panel">
            <div className="p-4 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-[var(--club-primary)]" />
                  <span className="font-display text-base font-extrabold">
                    Semáforo do Orçamento Supabase
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider ${
                      usage.semaphore === 'green'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : usage.semaphore === 'yellow'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                          : 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                    }`}
                  >
                    {usage.semaphore === 'green'
                      ? 'Verde (<30% meta)'
                      : usage.semaphore === 'yellow'
                        ? 'Amarelo (30–60% meta)'
                        : 'Vermelho (>60% meta)'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--ink-secondary)] font-tabular">
                  Sessão ativa há {usage.elapsedMinutes.toFixed(1)} min · Projeção: {usage.scenario.referencePlayers} jogadores × {usage.scenario.hoursPerPlayerPerDay}h/dia × {usage.scenario.daysPerMonth}d
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEconomyModeOverride(usage.economyMode ? false : true)}
                  className={`min-h-[36px] px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border ${
                    usage.economyMode
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-[var(--surface-subtle)] text-[var(--ink-primary)] border-[var(--border-hairline)]'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>
                    Modo Econômico: {usage.economyMode ? 'ATIVO' : 'Inativo'}
                    {usage.economyModeOverride !== null ? ' (manual)' : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => resetUsageMeter()}
                  className="min-h-[36px] px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Zerar</span>
                </button>
              </div>
            </div>

            {/* Real-time session rates */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                <p className="text-[11px] text-[var(--ink-muted)]">Download / min</p>
                <p className="font-tabular text-base font-extrabold mt-0.5">
                  {formatBytesCompact(usage.bytesDownPerMin)}
                </p>
                <p className="text-[10px] text-[var(--ink-secondary)] font-tabular">
                  Total: {formatBytesCompact(usage.bytesDown)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                <p className="text-[11px] text-[var(--ink-muted)]">Upload / min</p>
                <p className="font-tabular text-base font-extrabold mt-0.5">
                  {formatBytesCompact(usage.bytesUpPerMin)}
                </p>
                <p className="text-[10px] text-[var(--ink-secondary)] font-tabular">
                  Total: {formatBytesCompact(usage.bytesUp)} ({usage.httpRequests} reqs)
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                <p className="text-[11px] text-[var(--ink-muted)]">Msgs Realtime / min</p>
                <p className="font-tabular text-base font-extrabold mt-0.5">
                  {usage.realtimeMsgsPerMin.toFixed(1)}
                </p>
                <p className="text-[10px] text-[var(--ink-secondary)] font-tabular">
                  Cobradas: {usage.realtimeBilledMessages} ({usage.realtimeRawEvents} eventos)
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                <p className="text-[11px] text-[var(--ink-muted)]">Edge Functions</p>
                <p className="font-tabular text-base font-extrabold mt-0.5">
                  {usage.edgeInvocations}
                </p>
                <p className="text-[10px] text-[var(--ink-secondary)] font-tabular">
                  {usage.edgeCallsPerMin.toFixed(2)} / min
                </p>
              </div>
            </div>

            {/* Monthly projection table */}
            <div className="rounded-xl border border-[var(--border-hairline)] overflow-hidden">
              <div className="px-3.5 py-2 bg-[var(--surface-subtle)] font-bold">
                Projeção Mensal ({usage.scenario.referencePlayers} jogadores × {usage.scenario.hoursPerPlayerPerDay}h/dia × {usage.scenario.daysPerMonth} dias · 16 bots)
              </div>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--ink-muted)]">
                    <th className="py-2 px-3 text-left">Recurso</th>
                    <th className="py-2 px-3 text-right">Projeção</th>
                    <th className="py-2 px-3 text-right">Meta Projeto</th>
                    <th className="py-2 px-3 text-right">Limite Free</th>
                    <th className="py-2 px-3 text-right">% Meta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] font-tabular">
                  <tr>
                    <td className="py-2 px-3 font-sans font-medium">Egress Total</td>
                    <td className="py-2 px-3 text-right font-bold">
                      {formatBytesCompact(usage.projectedMonthly.egressBytes)}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--ink-muted)]">
                      {formatBytesCompact(PROJECT_TARGETS.egressBytes)}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--ink-muted)]">
                      {formatBytesCompact(FREE_LIMITS.egressBytes)}
                    </td>
                    <td className="py-2 px-3 text-right font-bold">
                      {usage.targetPct.egress.toFixed(1)}%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-medium">Mensagens Realtime</td>
                    <td className="py-2 px-3 text-right font-bold">
                      {Math.round(usage.projectedMonthly.realtimeMessages).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--ink-muted)]">
                      {PROJECT_TARGETS.realtimeMessages.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--ink-muted)]">
                      {FREE_LIMITS.realtimeMessages.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2 px-3 text-right font-bold">
                      {usage.targetPct.realtimeMessages.toFixed(1)}%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-sans font-medium">Edge Functions</td>
                    <td className="py-2 px-3 text-right font-bold">
                      {Math.round(usage.projectedMonthly.edgeInvocations).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--ink-muted)]">
                      {PROJECT_TARGETS.edgeInvocations.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2 px-3 text-right text-[var(--ink-muted)]">
                      {FREE_LIMITS.edgeInvocations.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2 px-3 text-right font-bold">
                      {usage.targetPct.edgeInvocations.toFixed(1)}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Top consumers */}
            <div className="rounded-xl border border-[var(--border-hairline)] overflow-hidden">
              <div className="px-3.5 py-2 bg-[var(--surface-subtle)] font-bold">
                Top Endpoints / Eventos por Volume
              </div>
              {usage.topConsumers.length === 0 ? (
                <div className="p-4 text-center text-[var(--ink-muted)]">
                  Nenhuma chamada de rede ou evento Realtime registrado nesta sessão ainda.
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] max-h-52 overflow-y-auto">
                  {usage.topConsumers.map((item) => (
                    <div key={item.key} className="px-3 py-2 flex items-center justify-between gap-2 font-tabular">
                      <div className="min-w-0">
                        <p className="font-bold truncate">{item.key}</p>
                        <p className="text-[10px] text-[var(--ink-muted)]">
                          {item.count}× · ↑ {formatBytesCompact(item.bytesUp)} · ↓ {formatBytesCompact(item.bytesDown)}
                          {item.billedMessages > 0 ? ` · ${item.billedMessages} msgs` : ''}
                        </p>
                      </div>
                      <span className="font-bold shrink-0">
                        {formatBytesCompact(item.totalBytes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </MotionSheetModal>
  );
};
