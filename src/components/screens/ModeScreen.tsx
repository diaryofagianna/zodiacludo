import React from 'react';
import { ArrowRight, Bot, MonitorSmartphone, Users, Zap } from 'lucide-react';
import type { PlayerProfile } from '../../game/playerProfile.ts';
import type { BotDifficulty, DiceMode } from '../../game/rules.ts';
import { I18N, type Lang } from '../../i18n.ts';
import type { PreGameScreen } from './roomCode.ts';

interface ModeScreenProps {
  lang: Lang;
  onNavigate: (s: PreGameScreen) => void;
  localDiceMode: DiceMode;
  onChangeLocalDiceMode: (mode: DiceMode) => void;
  botDifficulty: BotDifficulty;
  onChangeBotDifficulty: (diff: BotDifficulty) => void;
  playerProfile: PlayerProfile;
  onStartQuickPlay: () => void;
  onStartVsAi: () => void;
  onlineEnabled: boolean;
}

/** Nội dung màn chọn chế độ — đặt trong PreGameShell để có nút quay lại và thẻ cuộn. */
export const ModeScreen: React.FC<ModeScreenProps> = ({
  lang,
  onNavigate,
  localDiceMode,
  onChangeLocalDiceMode,
  botDifficulty,
  onChangeBotDifficulty,
  playerProfile,
  onStartQuickPlay,
  onStartVsAi,
  onlineEnabled,
}) => {
  const t = I18N[lang];

  return (
    <div className="mt-4 sm:mt-5 space-y-4 sm:space-y-5">
      {playerProfile.gamesPlayed > 0 && (
        <div className="text-xs font-semibold text-[#5B4435] font-mono tabular-nums">
          {t.careerStats(playerProfile.gamesPlayed, playerProfile.wins, playerProfile.kicks)}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          data-start="true"
          onClick={onStartVsAi}
          className="text-left p-4 rounded-[20px] border-2 border-[#321E14] bg-[#C3DCCA] hover:bg-[#B4D3BD] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="w-10 h-10 rounded-xl bg-[#FAF0DC] border border-[#321E14] text-[#321E14] flex items-center justify-center">
              <Bot className="w-5 h-5" />
            </span>
            <ArrowRight className="w-4 h-4 text-[#321E14]" />
          </div>
          <div className="mt-2.5 font-display text-lg font-extrabold text-[#321E14]">
            {t.modeVsAiTitle}
          </div>
          <p className="mt-1 text-xs text-[#321E14]/85">{t.modeVsAiDesc}</p>
        </button>

        {onlineEnabled && (
          <button
            type="button"
            onClick={() => onNavigate('ONLINE_ENTRY')}
            className="text-left p-4 rounded-[20px] border-2 border-[#321E14] bg-[#FAB4B4] hover:bg-[#F5A1A1] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="w-10 h-10 rounded-xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </span>
              <ArrowRight className="w-4 h-4 text-[#321E14]" />
            </div>
            <div className="mt-2.5 font-display text-lg font-extrabold text-[#321E14]">
              {t.modeOnlineTitle}
            </div>
            <p className="mt-1 text-xs text-[#321E14]/85">{t.modeOnlineDesc}</p>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate('LOCAL_SETUP')}
          className="text-left p-4 rounded-[20px] border-2 border-[#321E14] bg-[#FAD282] hover:bg-[#F6C66A] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="w-10 h-10 rounded-xl bg-[#FAF0DC] border border-[#321E14] text-[#321E14] flex items-center justify-center">
              <MonitorSmartphone className="w-5 h-5" />
            </span>
            <ArrowRight className="w-4 h-4 text-[#321E14]" />
          </div>
          <div className="mt-2.5 font-display text-lg font-extrabold text-[#321E14]">
            {t.modeLocalTitle}
          </div>
          <p className="mt-1 text-xs text-[#321E14]/85">{t.modeLocalDesc}</p>
        </button>

        <button
          type="button"
          onClick={onStartQuickPlay}
          className="text-left p-4 rounded-[20px] border-2 border-[#321E14] bg-[#F5CAD9] hover:bg-[#EFB8CB] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="w-10 h-10 rounded-xl bg-[#321E14] text-[#FAF0DC] flex items-center justify-center">
              <Zap className="w-5 h-5" />
            </span>
            <ArrowRight className="w-4 h-4 text-[#321E14]" />
          </div>
          <div className="mt-2.5 font-display text-lg font-extrabold text-[#321E14]">
            {t.modeQuickTitle}
          </div>
          <p className="mt-1 text-xs text-[#321E14]/85">{t.modeQuickDesc}</p>
        </button>
      </div>

      {/* Dice Rule & AI Difficulty Toggles */}
      <div className="space-y-2.5 pt-3 border-t border-[#321E14]/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-bold text-[#321E14]">
            {t.defaultDiceLabel}
          </span>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/30 rounded-xl max-w-full">
            <button
              type="button"
              onClick={() => onChangeLocalDiceMode('two')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                localDiceMode === 'two' ? 'bg-[#321E14] text-[#FAF0DC]' : 'text-[#321E14]'
              }`}
            >
              {t.twoDiceTrad}
            </button>
            <button
              type="button"
              onClick={() => onChangeLocalDiceMode('one')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                localDiceMode === 'one' ? 'bg-[#321E14] text-[#FAF0DC]' : 'text-[#321E14]'
              }`}
            >
              {t.oneDiceLong}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-bold text-[#321E14]">
            {t.botDifficultyLabel}
          </span>
          <div className="flex items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/30 rounded-xl max-w-full">
            {(['casual', 'smart'] as BotDifficulty[]).map((diff) => (
              <button
                key={diff}
                type="button"
                onClick={() => onChangeBotDifficulty(diff)}
                className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  botDifficulty === diff ? 'bg-[#321E14] text-[#FAF0DC]' : 'text-[#321E14]'
                }`}
              >
                {diff === 'casual' ? t.botCasual : t.botSmart}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModeScreen;
