import React, { useState } from 'react';
import { MotionSheetModal } from '../../motion/components';
import { useCareer } from '../../store/CareerContext';

const STEPS = [
  {
    titulo: '1. Seu Clube e Tema Dinâmico',
    texto: 'Toda a interface adota as cores oficiais do seu clube. Em Meu Clube, monte a escalação arrastando atletas no campo 2D, escolha sua formação, um dos 6 estilos de jogo (Contra-ataque, Bola longa, Jogada pelas pontas, Chute de fora, Equilibrado ou Posse de bola) e sua postura inicial.',
  },
  {
    titulo: '2. Mercado, Leilões e Ofertas de Bots',
    texto: 'Contrate atletas das 5 grandes ligas europeias + Argentina, Uruguai e Paraguai com valores realistas pela fase atual de cada jogador. Você também recebe propostas à vista de clubes bots em Ofertas Recebidas para fazer caixa e aliviar a folha.',
  },
  {
    titulo: '3. Partida 2D Ao Vivo Sincronizada',
    texto: 'Acompanhe toda a movimentação dos jogadores com a bola no campo 2D 100% sincronizado com a narração logo abaixo. Altere rapidamente a postura (Atacar, Equilibrado, Defender, Pressão), o estilo de jogo e faça substituições arrastando na formação 2D.',
  },
  {
    titulo: '4. Painel Admin e Modo de Teste Acelerado',
    texto: 'Como administrador da liga, use o botão Admin no topo para acelerar o relógio (60x / 600x / +5h), disparar a próxima rodada ao vivo, editar jogadores/clubes, importar/exportar JSON e rodar a calibração de 10.000 partidas.',
  },
];

export const TutorialModal: React.FC = () => {
  const { showTutorialModal, setShowTutorialModal } = useCareer();
  const [step, setStep] = useState(0);
  const current = STEPS[step];

  return (
    <MotionSheetModal
      open={showTutorialModal}
      onClose={() => setShowTutorialModal(false)}
      title="Guia Rápido — Brasileirão 2026"
      subtitle={`Passo ${step + 1} de ${STEPS.length}`}
    >
      <div className="space-y-5">
        <div className="flex gap-1.5">
          {STEPS.map((_, idx) => (
            <div
              key={idx}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                idx <= step ? 'bg-[var(--club-primary)]' : 'bg-[var(--surface-subtle)]'
              }`}
            />
          ))}
        </div>

        <div className="space-y-2">
          <h3 className="font-display text-2xl font-bold text-[var(--ink-primary)]">{current.titulo}</h3>
          <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">{current.texto}</p>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] text-sm font-semibold disabled:opacity-40"
          >
            Anterior
          </button>
          {step < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-sm font-semibold"
            >
              Próximo
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowTutorialModal(false);
                setStep(0);
              }}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--club-primary)] text-[var(--club-contrast)] text-sm font-semibold"
            >
              Começar a Jogar
            </button>
          )}
        </div>
      </div>
    </MotionSheetModal>
  );
};
