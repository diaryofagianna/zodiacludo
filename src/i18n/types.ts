import type { CharacterId } from '../game/characters.ts';
import type { SeatIndex } from '../game/boardGeometry.ts';

export type Lang = 'vn' | 'en' | 'ru';

/** BCP-47 tags for <html lang>; the internal Lang code 'vn' is not a valid language tag. */
export const HTML_LANG: Record<Lang, string> = { vn: 'vi', en: 'en', ru: 'ru' };

export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: 'vn', label: 'Tiếng Việt', short: 'VI' },
  { id: 'en', label: 'English', short: 'EN' },
  { id: 'ru', label: 'Русский', short: 'RU' },
];

export const LANG_OPTIONS: { code: Lang; label: string }[] = [
  { code: 'vn', label: 'VI' },
  { code: 'en', label: 'EN' },
  { code: 'ru', label: 'RU' },
];

export interface GameLogEntry {
  id: string;
  seat: SeatIndex;
  kind: 'roll' | 'deploy' | 'move' | 'kick' | 'finish' | 'skip' | 'win';
  dice?: number[];
  steps?: number;
  kicks?: number;
}

export interface I18nStrings {
  brandTitle: string;
  brandSubtitle: string;
  bootImageAlt: string;
  bootReady: string;
  bootLoading: string;
  bootEnter: string;
  bootAutoDismissPaused: string;
  webglErrorTitle: string;
  webglErrorDesc: string;
  boardFallbackTitle: string;
  boardFallbackContextLost: string;
  boardFallbackRetry: string;
  boardFallbackWaiting: string;

  characterSelectorTitle: string;
  characterPickerTitle: (seatName: string) => string;
  characterPickerHint: string;
  characterCloseAria: string;
  zodiacTakenLabel: string;
  characterNames: Record<CharacterId, string>;
  characterTaglines: Record<CharacterId, string>;
  seatNames: Record<SeatIndex, string>;
  seatShortNames: Record<SeatIndex, string>;

  homeTagline: string;
  modeBot: string;
  modeBotDesc: string;
  modeLocal: string;
  modeLocalDesc: string;
  modeOnline: string;
  modeOnlineSoon: string;
  homeFootnote: string;
  languageLabel: string;
  settingsButton: string;
  installAppButton: string;
  installAppIosTitle: string;
  installAppIosSteps: string;
  installAppClose: string;
  mascotExportButton: string;
  mascotExportTitle: string;
  mascotExportHint: string;
  mascotExportSheet: string;
  mascotExportAll: string;
  mascotExportOne: (name: string) => string;
  mascotExportRendering: (done: number, total: number) => string;
  mascotExportError: string;

  // Home kiểu mới: chọn linh vật + CTA + hồ sơ
  startPlaying: string;
  playWithFriends: string;
  onlineComingSoon: string;
  careerStats: (games: number, wins: number, kicks: number) => string;
  /** Nhãn nút loa khi đang tắt tiếng (hành động là bật lại). */
  muteOn: string;
  /** Nhãn nút loa khi đang bật tiếng (hành động là tắt đi). */
  muteOff: string;
  wakingServerTitle: string;
  connectingRoomStatus: string;
  homeHint: string;
  recordsButton: string;
  rulesButton: string;

  modeTitle: string;
  modePickHint: string;
  modeVsAiTitle: string;
  modeVsAiDesc: string;
  modeOnlineTitle: string;
  modeOnlineDesc: string;
  modeLocalTitle: string;
  modeQuickTitle: string;
  modeQuickDesc: string;
  defaultDiceLabel: string;
  twoDiceTrad: string;
  oneDice: string;
  botDifficultyLabel: string;

  rulesTitle: string;
  rulesClose: string;
  rulesSections: { title: string; body: string }[];

  recordsTitle: string;
  recordsTabProfile: string;
  recordsTabMatches: string;
  recordsGames: string;
  recordsWins: string;
  recordsWinRate: string;
  recordsKicks: string;
  recordsProfileNote: string;
  recordsNoMatches: string;
  recordsNoMatchesHint: string;
  recordsWin: string;
  recordsLoss: string;
  recordsDraw: string;
  recordsTurns: (turns: number) => string;
  recordsKicksInMatch: (kicks: number) => string;

  onlineEntryTitle: string;
  onlineEntryBody: string;
  onlineEntryNote: string;

  setupTitle: string;
  setupBot: string;
  setupLocal: string;
  playersLabel: string;
  diceLabel: string;
  diceOne: string;
  diceOneDesc: string;
  diceTwo: string;
  diceTwoDesc: string;
  botLevelLabel: string;
  botCasual: string;
  botSmart: string;
  botSeatTag: string;
  humanSeatTag: string;
  seatLabel: (index: number) => string;
  startMatch: string;
  back: string;
  firstSeatLabel: string;
  firstSeatRandom: string;
  yourSeatLabel: string;

  // Thiết lập ván chuyền tay nâng cao (LocalSetupScreen) + màn chuyển lượt
  localSetupTitle: string;
  playerCountLabel: string;
  defaultPlayerHuman: (seatName: string) => string;
  defaultPlayerBot: (seatName: string) => string;
  defaultPlayerYou: (seatName: string) => string;
  diceModeLabel: string;
  twoDiceShort: string;
  ctrlHuman: string;
  ctrlBot: string;
  ctrlOff: string;
  needTwoTeams: string;
  enter3dBoard: string;
  turnHandoffToggleLabel: string;
  turnHandoffToggleDesc: string;
  turnHandoffKicker: string;
  turnHandoffTitle: (name: string) => string;
  turnHandoffDesc: string;
  turnHandoffReadyBtn: string;

  // Online (v1.1) — port từ cocangua, ẩn sau cờ ONLINE_ENABLED cho tới khi có lớp net
  wakingServerDesc: string;
  connConnecting: string;
  connConnected: string;
  connReconnecting: string;
  connDisconnected: string;
  defaultOnlinePlayer: string;
  wsConnectError: string;
  displayNameLabel: string;
  displayNamePlaceholder: string;
  roomCodePlaceholder: string;
  roomCodeAria: string;
  pasteRoomCode: string;
  pasteFailedHint: string;
  createRoom: string;
  joinRoom: string;
  resumeSavedRoomBtn: (code: string) => string;
  roomLookupMissing: string;
  roomLookupPlaying: string;
  roomLookupFound: (players: number, openSeats: number) => string;
  lobbyTitle: string;
  inviteCodeLabel: string;
  copiedCodeOnly: string;
  copyCodeOnly: string;
  copiedInvite: string;
  copyInvite: string;
  shareInviteNative: string;
  youTag: string;
  hostTag: string;
  lobbyPlayerReady: string;
  lobbyPlayerNotReady: string;
  statusReconnecting: string;
  statusBot: string;
  statusClosed: string;
  statusWaiting: string;
  chooseSeat: string;
  seatWaitShort: string;
  seatBotShort: string;
  seatOffShort: string;
  turnTimerLabel: string;
  turnTimerSec: (s: number) => string;
  startingSeatLabel: string;
  startingSeatRandom: string;
  deleteRoomConfirmTitle: string;
  cancelBtn: string;
  deleteRoomConfirmBtn: string;
  deleteRoomBtn: string;
  lobbyNotReadyBtn: string;
  lobbyReadyBtn: string;
  waitingForHost: string;

  turnBanner: (seatName: string, characterName: string) => string;
  rollButton: string;
  rollAgainButton: string;
  botThinking: string;
  chooseHorseHint: string;
  chooseTargetHint: string;
  shortcutHint: string;
  movesTitle: string;
  moveDeploy: string;
  moveTrack: (steps: number) => string;
  moveHomeEnter: string;
  moveHomeMove: string;
  moveCapture: string;
  moveFinish: string;
  pickDieTitle: string;
  dieAria: (value: number) => string;
  dieUsedAria: (value: number) => string;
  progressTitle: string;
  homePieces: (done: number) => string;
  menuButton: string;
  restartButton: string;
  homeButton: string;
  closeButton: string;
  soundOn: string;
  soundOff: string;
  cameraReset: string;
  zoomIn: string;
  zoomOut: string;
  cameraLock: string;

  victoryTitle: (winner: string) => string;
  victoryBotTitle: string;
  rankingTitle: string;
  rankRow: (seat: string, character: string, done: number, points: number) => string;
  playAgain: string;
  backHome: string;
  drawTitle: string;
  victoryFinishedRoomNote: string;

  leaveConfirmTitle: string;
  leaveConfirmBody: string;
  cancel: string;
  confirm: string;

  // Keys for upgraded UI components
  backLabel: string;
  pieceAria: (characterName: string, seatName: string, horseNum: number) => string;
  rulesModalTitle: string;
  rulesCloseAria: string;
  rulesAcknowledge: string;

  pauseTitle: string;
  pauseModalTitle: string;
  pauseOnlineNote: string;
  pauseLocalNote: string;
  resumeGame: string;
  restartGame: string;
  backToLobby: string;
  backToHome: string;
  exportBoardTitle: string;
  exportBoardSaved: string;
  quitOnlineConfirmTitle: string;
  quitOnlineConfirmDesc: string;
  quitOnlineConfirmBtn: string;

  victoryKicker: string;
  victoryTurnLimitKicker: string;
  victoryForfeitKicker: string;
  victoryDrawTitle: string;
  victoryWinner: (name: string) => string;
  victoryStatsTurns: (turns: number) => string;
  victoryStatsKicks: (kicks: number) => string;
  rankLabel: (rank: number) => string;
  rankTiedLabel: (rank: number) => string;
  rankExcludedTag: string;
  playerStandingsTitle: string;
  excludedBotsTitle: string;
  finishedFirstTag: string;
  victoryBotExcludedNote: string;
  groupForfeitedTag: string;
  shareResult: string;
  copiedResult: string;
  shareSummary: (
    winner: string,
    seatName: string,
    turns: number,
    kicks: number | null
  ) => string;

  replayButton: string;
  replayModalTitle: string;
  replayCloseAria: string;
  replayEmpty: string;
  replayStepLabel: (step: number, total: number) => string;
  replayPrev: string;
  replayNext: string;
  replayPlay: string;
  replayPause: string;
  replayEventStart: string;
  replayEventRoll: (diceText: string) => string;
  replayEventMove: string;
  replayEventKick: string;
  replayEventFinish: string;
  replayEventSkip: string;
  replayEventWin: string;
  replayOnlineTitle: string;
  replayOnlineUnavailable: string;
  accountButton: string;
  accountGuest: string;
  accountSignIn: string;
  accountSignInGoogle: string;
  accountSignInApple: string;
  accountSignedIn: string;
  accountSignOut: string;
  accountDelete: string;
  accountDeleteConfirm: string;
  accountLinked: string;
  accountGuestLinkedElsewhere: string;
  accountUnconfigured: string;
  accountErrorPopupBlocked: string;
  accountErrorTimeout: string;
  accountErrorNetwork: string;
  accountErrorToken: string;
  leaderboardGlobalTitle: string;
  leaderboardMinGames: (n: number) => string;
  leaderboardEmpty: string;
  leaderboardLoading: string;
  leaderboardRank: string;
  leaderboardPoints: string;

  recordsModalTitle: string;
  recordsCloseAria: string;
  recordsTabHistory: string;
  recordsTabLeaderboard: string;
  recordsStatGames: string;
  recordsStatWins: string;
  recordsStatWinRate: string;
  recordsStatKicks: string;
  recordsLocalStatsNote: string;
  recordsSaveProfile: string;
  recordsSavedNotice: string;
  recordsHistoryGuestNote: string;
  recordsHistoryEmpty: string;
  recordsWonBadge: string;
  recordsLostBadge: string;
  recordsLocalBadge: string;
  recordsModeAi: string;
  recordsModeLocal: string;
  recordsModeOnline: string;
  recordsLeaderboardLocalHint: string;
  recordsLeaderboardEmpty: string;
  recordsGuestHint: string;
  recordsRefresh: string;

  turnLabel: (turns: number) => string;
  bonusRollBadge: string;
  copiedShort: string;
  inviteShort: string;
  playingStatus: string;
  matchLogButton: string;
  matchLogTitle: string;
  cameraLockTitle: string;
  cameraUnlockTitle: string;
  resetCameraTitle: string;
  zoomInTitle: string;
  zoomOutTitle: string;
  closedSeat: string;
  roomInviteMobile: (code: string) => string;
  reconnectingBanner: string;
  emojiReactionsLabel: string;
  quickReactions: string[];
  chatReportAria: string;
  chatPlaceholder: string;
  chatSendAria: string;
  chatButton: string;
  dieFilterTitle: (value: number) => string;
  rollDiceBtn: string;
  takeControlBtn: string;
  promptChooseCell: string;
  promptPickHorse: (diceText: string) => string;
  promptNoMoves: string;
  promptBotThinking: (name: string) => string;
  promptWaitingPlayer: (name: string) => string;
}

