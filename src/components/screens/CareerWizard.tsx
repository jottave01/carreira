import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Copy, KeyRound, Link2, ShieldCheck } from 'lucide-react';
import { CareerConfig, DifficultyPreset, TransferDifficulty } from '../../types/domain';
import { createDefaultConfig, useCareer } from '../../store/CareerContext';
import { getBotDifficultyProfile } from '../../services/aiTacticsService';
import {
  TRANSFER_DIFFICULTY_LIST,
  getTransferDifficultyProfile,
} from '../../engine/transferNegotiation';
import { MOTION_DURATIONS, MOTION_EASINGS } from '../../motion/tokens';

const PRESET_VALUES: Record<
  DifficultyPreset,
  Pick<
    CareerConfig,
    'nivelBots' | 'dificuldadeContratacao' | 'frequenciaLesoes' | 'intensidadeFadiga' | 'rigorCartoes' | 'aleatoriedade' | 'rigorFinanceiro' | 'ritmoEvolucao'
  >
> = {
  Casual: {
    nivelBots: 58,
    dificuldadeContratacao: 'Fácil',
    frequenciaLesoes: 20,
    intensidadeFadiga: 38,
    rigorCartoes: 40,
    aleatoriedade: 60,
    rigorFinanceiro: 35,
    ritmoEvolucao: 80,
  },
  Realista: {
    nivelBots: 76,
    dificuldadeContratacao: 'Normal',
    frequenciaLesoes: 35,
    intensidadeFadiga: 55,
    rigorCartoes: 55,
    aleatoriedade: 50,
    rigorFinanceiro: 65,
    ritmoEvolucao: 60,
  },
  Hardcore: {
    nivelBots: 92,
    dificuldadeContratacao: 'Rigoroso',
    frequenciaLesoes: 58,
    intensidadeFadiga: 78,
    rigorCartoes: 72,
    aleatoriedade: 38,
    rigorFinanceiro: 90,
    ritmoEvolucao: 45,
  },
};

const STEP_LABELS = ['Geral', 'Calendário', 'Janelas', 'Dificuldade', 'Economia', 'Revisão'];

export const CareerWizard: React.FC = () => {
  const { state, createCareerFromWizard, goToEntry, pushToast } = useCareer();
  const [step, setStep] = useState(0);
  const [userName, setUserName] = useState(() =>
    state.currentUserName && state.currentUserName !== 'Técnico Admin'
      ? state.currentUserName
      : 'Técnico Admin'
  );
  const [config, setConfig] = useState<CareerConfig>(() => createDefaultConfig());
  const [copiedCode, setCopiedCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(false);

  const update = <K extends keyof CareerConfig>(key: K, val: CareerConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: val }));
  };

  const applyPreset = (preset: DifficultyPreset) => {
    setConfig((prev) => ({ ...prev, preset, ...PRESET_VALUES[preset] }));
  };

  const handleCopyCode = () => {
    const code = config.roomCode ?? config.id;
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(true);
    pushToast({ titulo: 'Código da sala copiado!', mensagem: code, tipo: 'sucesso' });
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(config.linkConvite).catch(() => {});
    setCopied(true);
    pushToast({ titulo: 'Link copiado!', mensagem: config.linkConvite, tipo: 'sucesso' });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCreate = async () => {
    if (!config.nome.trim() || !userName.trim()) {
      pushToast({ titulo: 'Campos obrigatórios', mensagem: 'Informe o nome da carreira e o seu nome de técnico.', tipo: 'alerta' });
      return;
    }
    setCreating(true);
    try {
      await createCareerFromWizard(config, userName.trim());
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)] py-6 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={goToEntry}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-card)] inline-flex items-center gap-2 text-sm font-semibold hover:bg-[var(--surface-subtle)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar</span>
          </button>
          <div className="text-right">
            <h1 className="font-display text-3xl font-extrabold leading-none">Nova Carreira 2026</h1>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              Etapa {step + 1} de {STEP_LABELS.length} · {STEP_LABELS[step]}
            </p>
          </div>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-6 gap-1.5">
          {STEP_LABELS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              className="text-left group"
            >
              <div
                className={`h-2 rounded-full transition-colors ${
                  idx <= step ? 'bg-emerald-700 dark:bg-emerald-500' : 'bg-[var(--surface-subtle)]'
                }`}
              />
              <span
                className={`block mt-1.5 text-[11px] font-semibold truncate ${
                  idx === step ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {idx + 1}. {label}
              </span>
            </button>
          ))}
        </div>

        {/* Step Content Card */}
        <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-5 sm:p-7 shadow-sm">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -14 }}
              transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter }}
              className="space-y-5"
            >
              {/* STEP 0: GERAL */}
              {step === 0 && (
                <>
                  <h2 className="font-display text-2xl font-bold">Configurações Gerais</h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">Nome da Carreira</span>
                      <input
                        type="text"
                        value={config.nome}
                        onChange={(e) => update('nome', e.target.value)}
                        placeholder="Ex: Liga dos Amigos 2026"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">Seu Nome (Admin)</span>
                      <input
                        type="text"
                        value={userName}
                        onChange={(e) => setUserName(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Vagas para Amigos na Sala: <strong className="font-tabular">{config.numHumanos}</strong>
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        value={config.numHumanos}
                        onChange={(e) => update('numHumanos', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">Idioma</span>
                      <select
                        value={config.idioma}
                        onChange={(e) => update('idioma', e.target.value as CareerConfig['idioma'])}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-sm font-medium"
                      >
                        <option value="pt-BR">Português (Brasil)</option>
                        <option value="es-ES">Español</option>
                        <option value="en-US">English</option>
                      </select>
                    </label>
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    Apenas quem receber o código da sala pode entrar como técnico. Os demais clubes da Série A são controlados pela CPU no campeonato. Carreira sem limite de temporadas.
                  </p>
                </>
              )}

              {/* STEP 1: CALENDÁRIO */}
              {step === 1 && (
                <>
                  <h2 className="font-display text-2xl font-bold">Calendário e Relógio Oficial</h2>
                  <p className="text-sm text-[var(--ink-secondary)]">
                    São disputadas 2 rodadas simultâneas por dia no fuso <strong>America/Sao_Paulo</strong>.
                  </p>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">Horário Rodada 1 (Diária)</span>
                      <input
                        type="time"
                        value={config.horarioRodada1}
                        onChange={(e) => update('horarioRodada1', e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-sm font-tabular"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">Horário Rodada 2 (Diária)</span>
                      <input
                        type="time"
                        value={config.horarioRodada2}
                        onChange={(e) => update('horarioRodada2', e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] text-sm font-tabular"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Duração Real da Partida (90'): <strong className="font-tabular">{config.duracaoPartidaMinutos} min</strong>
                      </span>
                      <input
                        type="range"
                        min={4}
                        max={20}
                        value={config.duracaoPartidaMinutos}
                        onChange={(e) => update('duracaoPartidaMinutos', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Intervalo (1º → 2º Tempo): <strong className="font-tabular">{config.intervaloMinutos} min</strong>
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        value={config.intervaloMinutos}
                        onChange={(e) => update('intervaloMinutos', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                  </div>
                </>
              )}

              {/* STEP 2: JANELAS E LEILÃO */}
              {step === 2 && (
                <>
                  <h2 className="font-display text-2xl font-bold">Janelas de Transferência e Leilão</h2>
                  <div className="grid sm:grid-cols-3 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Janela Inicial (pré-R1): <strong className="font-tabular">{config.janelaInicialHoras}h</strong>
                      </span>
                      <input
                        type="range"
                        min={6}
                        max={72}
                        step={6}
                        value={config.janelaInicialHoras}
                        onChange={(e) => update('janelaInicialHoras', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Duração do Leilão: <strong className="font-tabular">{config.duracaoLeilaoHoras}h</strong>
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={12}
                        value={config.duracaoLeilaoHoras}
                        onChange={(e) => update('duracaoLeilaoHoras', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Anti-Snipe (extensão): <strong className="font-tabular">+{config.antiSnipeMinutos} min</strong>
                      </span>
                      <input
                        type="range"
                        min={2}
                        max={15}
                        value={config.antiSnipeMinutos}
                        onChange={(e) => update('antiSnipeMinutos', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    Lances enviados nos últimos {config.antiSnipeMinutos} minutos estendem o cronômetro automaticamente, evitando roubo de último segundo.
                  </p>
                </>
              )}

              {/* STEP 3: DIFICULDADE E REALISMO */}
              {step === 3 && (
                <>
                  <h2 className="font-display text-2xl font-bold">Dificuldade e Realismo</h2>
                  <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[var(--surface-subtle)]">
                    {(['Casual', 'Realista', 'Hardcore'] as DifficultyPreset[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className={`min-h-[42px] rounded-lg text-sm font-bold transition-colors ${
                          config.preset === p
                            ? 'bg-emerald-800 text-white shadow-sm'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4 pt-1">
                    {(
                      [
                        ['nivelBots', 'Nível Tático dos Bots'],
                        ['frequenciaLesoes', 'Frequência de Lesões'],
                        ['intensidadeFadiga', 'Fadiga (2 rodadas/dia)'],
                        ['rigorCartoes', 'Rigor de Cartões & Suspensões'],
                        ['rigorFinanceiro', 'Rigor Financeiro (Fair Play)'],
                        ['ritmoEvolucao', 'Velocidade de Evolução'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="block space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold text-[var(--ink-secondary)]">{label}</span>
                          <span className="font-tabular font-bold">{config[key]}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={config[key]}
                          onChange={(e) => update(key, Number(e.target.value))}
                          className="w-full accent-emerald-700"
                        />
                      </label>
                    ))}
                  </div>

                  <div
                    data-testid="tactical-upset-engine-note"
                    className="p-3 rounded-xl bg-emerald-950/5 dark:bg-emerald-500/10 border border-emerald-700/20 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold text-emerald-800 dark:text-emerald-300">
                        Chances de Zebra definidas pelo Motor Tático
                      </p>
                      <p className="text-[11px] text-[var(--ink-secondary)] leading-snug">
                        As surpresas e zebras nas partidas são calculadas automaticamente pelo motor tático conforme a estratégia escolhida (formação, modelo de jogo e postura) e o nível de fadiga dos elencos.
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold uppercase tracking-wider shrink-0">
                      Automático
                    </span>
                  </div>

                  {/* Dificuldade de Contratação (EA FC 26) */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--ink-primary)]">
                        Dificuldade de Contratação (Mercado &amp; Empresários)
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {getTransferDifficultyProfile(config.dificuldadeContratacao).label}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="Dificuldade de Contratação"
                      data-testid="transfer-difficulty-selector"
                      className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                    >
                      {TRANSFER_DIFFICULTY_LIST.map((lvl: TransferDifficulty) => {
                        const active = (config.dificuldadeContratacao ?? 'Normal') === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => update('dificuldadeContratacao', lvl)}
                            aria-pressed={active}
                            className={`min-h-[42px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                              active
                                ? 'bg-emerald-800 text-white border-emerald-800 shadow-sm'
                                : 'bg-[var(--surface-canvas)] border-[var(--border-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                            }`}
                          >
                            {lvl}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                      {getTransferDifficultyProfile(config.dificuldadeContratacao).description}
                    </p>
                  </div>

                  {(() => {
                    const botProfile = getBotDifficultyProfile(config.nivelBots);
                    return (
                      <div
                        data-testid="bot-difficulty-preview"
                        className="p-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[var(--ink-primary)]">
                            IA dos Bots: {botProfile.tier} ({botProfile.nivelBots}%)
                          </span>
                          <span className="font-tabular text-[11px] text-[var(--ink-muted)] whitespace-nowrap">
                            Até {botProfile.maxSubs} trocas · {botProfile.inMatchCheckpoints.length} leituras/jogo
                          </span>
                        </div>
                        <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                          {botProfile.summary}
                        </p>
                      </div>
                    );
                  })()}
                </>
              )}

              {/* STEP 4: ECONOMIA */}
              {step === 4 && (
                <>
                  <h2 className="font-display text-2xl font-bold">Regras Econômicas (R$)</h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Limite Máximo de Elenco: <strong className="font-tabular">{config.limiteElenco} atletas</strong>
                      </span>
                      <input
                        type="range"
                        min={24}
                        max={40}
                        value={config.limiteElenco}
                        onChange={(e) => update('limiteElenco', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Multa Rescisória: <strong className="font-tabular">{config.multaRescisoriaMultiplicador.toFixed(1)}x valor</strong>
                      </span>
                      <input
                        type="range"
                        min={1.5}
                        max={4}
                        step={0.5}
                        value={config.multaRescisoriaMultiplicador}
                        onChange={(e) => update('multaRescisoriaMultiplicador', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Receita Bilheteria: <strong className="font-tabular">{Math.round(config.multiplicadorBilheteria * 100)}%</strong>
                      </span>
                      <input
                        type="range"
                        min={0.6}
                        max={1.6}
                        step={0.1}
                        value={config.multiplicadorBilheteria}
                        onChange={(e) => update('multiplicadorBilheteria', Number(e.target.value))}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                        Receita TV &amp; Patrocínio: <strong className="font-tabular">{Math.round(config.multiplicadorTv * 100)}%</strong>
                      </span>
                      <input
                        type="range"
                        min={0.6}
                        max={1.6}
                        step={0.1}
                        value={config.multiplicadorTv}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          update('multiplicadorTv', v);
                          update('multiplicadorPatrocinio', v);
                        }}
                        className="w-full accent-emerald-700"
                      />
                    </label>
                  </div>
                </>
              )}

              {/* STEP 5: REVISÃO & LINK */}
              {step === 5 && (
                <>
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="w-5 h-5" />
                    <h2 className="font-display text-2xl font-bold text-[var(--ink-primary)]">
                      Revisão e Link da Carreira
                    </h2>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-sm">
                    <div className="p-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                      <p className="text-xs text-[var(--ink-muted)]">Liga &amp; Participantes</p>
                      <p className="font-semibold mt-0.5">{config.nome}</p>
                      <p className="text-xs text-[var(--ink-secondary)] mt-1 font-tabular">
                        {config.numHumanos} humanos · {20 - config.numHumanos} bots · Temporadas ilimitadas
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                      <p className="text-xs text-[var(--ink-muted)]">Calendário (America/Sao_Paulo)</p>
                      <p className="font-semibold mt-0.5 font-tabular">
                        2 rodadas/dia ({config.horarioRodada1} e {config.horarioRodada2})
                      </p>
                      <p className="text-xs text-[var(--ink-secondary)] mt-1 font-tabular">
                        Partida {config.duracaoPartidaMinutos} min · Intervalo {config.intervaloMinutos} min
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                      <p className="text-xs text-[var(--ink-muted)]">Mercado e Leilões</p>
                      <p className="font-semibold mt-0.5 font-tabular">
                        Janela {config.janelaInicialHoras}h · Leilão {config.duracaoLeilaoHoras}h · Contratações {config.dificuldadeContratacao ?? 'Normal'}
                      </p>
                      <p className="text-xs text-[var(--ink-secondary)] mt-1">
                        Anti-snipe automático de +{config.antiSnipeMinutos} min
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[var(--surface-canvas)] border border-[var(--border-hairline)]">
                      <p className="text-xs text-[var(--ink-muted)]">Dificuldade e Economia</p>
                      <p className="font-semibold mt-0.5">{config.preset} · Bots {config.nivelBots}%</p>
                      <p className="text-xs text-[var(--ink-secondary)] mt-1 font-tabular">
                        Elenco máx. {config.limiteElenco} · Multa {config.multaRescisoriaMultiplicador}x
                      </p>
                    </div>
                  </div>

                  {/* Generated Room Code + Invite Link */}
                  <div className="p-4 rounded-xl bg-emerald-950/5 dark:bg-emerald-500/10 border border-emerald-700/20 space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                        <KeyRound className="w-4 h-4" />
                        <span>Código da Sala (envie para seus amigos)</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-lg font-mono font-extrabold tracking-[0.2em] bg-[var(--surface-card)] px-3.5 py-2.5 rounded-lg border border-[var(--border-hairline)]">
                          {config.roomCode ?? config.id}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="min-h-[44px] px-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#111814] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                          <span>{copiedCode ? 'Código Copiado' : 'Copiar Código'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                        <Link2 className="w-4 h-4" />
                        <span>Link de Convite Direto</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-xs font-tabular bg-[var(--surface-card)] px-3 py-2.5 rounded-lg border border-[var(--border-hairline)] truncate">
                          {config.linkConvite}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyLink}
                          className="min-h-[42px] px-3.5 rounded-lg bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                          <span>{copied ? 'Copiado' : 'Copiar Link'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Footer Navigation */}
          <div className="mt-7 pt-5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={step === 0 || creating}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="min-h-[46px] px-4 rounded-xl border border-[var(--border-hairline)] text-sm font-semibold disabled:opacity-35 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Anterior</span>
            </button>

            {step < STEP_LABELS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="min-h-[46px] px-6 rounded-xl bg-emerald-800 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-1.5"
              >
                <span>Avançar</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleCreate()}
                className="min-h-[48px] px-7 rounded-xl bg-emerald-800 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center gap-2 shadow-md cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{creating ? 'Criando Sala...' : 'Criar Sala e Escolher Clubes'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
