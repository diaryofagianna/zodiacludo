import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from './game/characters.ts';
import type { SeatIndex } from './game/boardGeometry.ts';
import { TURN_CAP, type BotDifficulty, type PlayerConfig, type SeatControl } from './game/rules.ts';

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
  shareSummary: (winner: string, seatName: string, turns: number, kicks: number) => string;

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

const CHARACTER_NAMES: Record<Lang, Record<CharacterId, string>> = {
  vn: {
    ty: 'Chuột Tý',
    suu: 'Trâu Sửu',
    dan: 'Hổ Dần',
    mao: 'Mèo Mão',
    thin: 'Rồng Thìn',
    ty_snake: 'Rắn Tỵ',
    ngo: 'Ngựa Ngọ',
    mui: 'Dê Mùi',
    than: 'Khỉ Thân',
    dau: 'Gà Dậu',
    tuat: 'Chó Tuất',
    hoi: 'Heo Hợi',
  },
  en: {
    ty: 'Rat',
    suu: 'Ox',
    dan: 'Tiger',
    mao: 'Cat',
    thin: 'Dragon',
    ty_snake: 'Snake',
    ngo: 'Horse',
    mui: 'Goat',
    than: 'Monkey',
    dau: 'Rooster',
    tuat: 'Dog',
    hoi: 'Pig',
  },
  ru: {
    ty: 'Крыса',
    suu: 'Бык',
    dan: 'Тигр',
    mao: 'Кот',
    thin: 'Дракон',
    ty_snake: 'Змея',
    ngo: 'Лошадь',
    mui: 'Коза',
    than: 'Обезьяна',
    dau: 'Петух',
    tuat: 'Собака',
    hoi: 'Свинья',
  },
};

const CHARACTER_TAGLINES: Record<Lang, Record<CharacterId, string>> = {
  vn: {
    ty: 'Nhanh nhảu, tinh nghịch',
    suu: 'Chậm mà chắc',
    dan: 'Dũng mãnh, bứt phá',
    mao: 'Mềm mại, khéo léo',
    thin: 'Uy nghi, bay cao',
    ty_snake: 'Bí ẩn, luồn lách',
    ngo: 'Bứt phá, kiêu hãnh',
    mui: 'Điềm tĩnh, kiên trì',
    than: 'Lém lỉnh, nhanh trí',
    dau: 'Kiêu hãnh, đúng giờ',
    tuat: 'Trung thành, gan dạ',
    hoi: 'Vui vẻ, may mắn',
  },
  en: {
    ty: 'Quick and cheeky',
    suu: 'Slow but sure',
    dan: 'Fierce and bold',
    mao: 'Soft and nimble',
    thin: 'Majestic sky rider',
    ty_snake: 'Mysterious and sly',
    ngo: 'Born to sprint',
    mui: 'Calm and stubborn',
    than: 'Clever little trickster',
    dau: 'Proud and punctual',
    tuat: 'Loyal and brave',
    hoi: 'Jolly and lucky',
  },
  ru: {
    ty: 'Быстрая и дерзкая',
    suu: 'Медленно, но верно',
    dan: 'Смелый и яростный',
    mao: 'Мягкая и ловкая',
    thin: 'Величественный дракон',
    ty_snake: 'Таинственная и хитрая',
    ngo: 'Рождена для скачек',
    mui: 'Спокойная и упрямая',
    than: 'Хитрый проказник',
    dau: 'Гордый и точный',
    tuat: 'Верный и храбрый',
    hoi: 'Весёлый и удачливый',
  },
};

const SEAT_NAMES: Record<Lang, Record<SeatIndex, string>> = {
  vn: { 0: 'Đỏ', 1: 'Xanh Lá', 2: 'Vàng', 3: 'Xanh Dương' },
  en: { 0: 'Red', 1: 'Green', 2: 'Yellow', 3: 'Blue' },
  ru: { 0: 'Красный', 1: 'Зелёный', 2: 'Жёлтый', 3: 'Синий' },
};

const SEAT_SHORT: Record<Lang, Record<SeatIndex, string>> = {
  vn: { 0: 'Đỏ', 1: 'Lá', 2: 'Vàng', 3: 'Lam' },
  en: { 0: 'Red', 1: 'Green', 2: 'Yellow', 3: 'Blue' },
  ru: { 0: 'Красн', 1: 'Зел', 2: 'Жёлт', 3: 'Син' },
};

const vn: I18nStrings = {
  brandTitle: 'Zodiac Ludo',
  brandSubtitle: 'Cuộc đua 12 con giáp',
  bootImageAlt: 'Bàn cờ Zodiac Ludo giữa vũ trụ',
  bootReady: 'Sẵn sàng vào cuộc đua',
  bootLoading: 'Đang thắp sáng vũ trụ…',
  bootEnter: 'Vào chơi',
  bootAutoDismissPaused: 'Đang giữ · thả tay để tiếp tục',
  webglErrorTitle: 'Trình duyệt chưa hỗ trợ 3D',
  webglErrorDesc: 'Hãy bật WebGL hoặc thử trình duyệt khác để xem bàn cờ 3D.',

  characterSelectorTitle: 'Chọn linh vật cho từng ghế',
  characterPickerTitle: (seatName) => `Chọn linh vật cho ghế ${seatName}`,
  characterPickerHint: 'Mỗi con giáp chỉ là ngoại hình — luật chơi không đổi',
  characterCloseAria: 'Đóng bảng chọn linh vật',
  zodiacTakenLabel: 'Đã chọn',
  characterNames: CHARACTER_NAMES.vn,
  characterTaglines: CHARACTER_TAGLINES.vn,
  seatNames: SEAT_NAMES.vn,
  seatShortNames: SEAT_SHORT.vn,

  homeTagline: 'Một cuộc đua ngựa nhỏ, thật nhiều niềm vui',
  modeBot: 'Đấu với máy',
  modeBotDesc: '1 người + bot, chơi ngoại tuyến',
  modeLocal: 'Chơi cùng máy',
  modeLocalDesc: '2–4 người chuyền tay',
  modeOnline: 'Phòng online',
  modeOnlineSoon: 'Sắp ra mắt',
  homeFootnote: 'Không cần tài khoản · Một chạm để đi quân',
  languageLabel: 'Ngôn ngữ',
  settingsButton: 'cài đặt',
  installAppButton: 'cài đặt ứng dụng',
  installAppIosTitle: 'cài đặt trên iphone / ipad',
  installAppIosSteps: '1. chạm nút chia sẻ trên safari. 2. cuộn xuống và chọn thêm vào màn hình chính.',
  installAppClose: 'đóng',
  mascotExportButton: 'xuất ảnh linh vật 3d',
  mascotExportTitle: 'xuất ảnh linh vật 3d',
  mascotExportHint: 'png nền trong suốt cho cả 12 linh vật theo màu đội.',
  mascotExportSheet: 'tải bảng tổng hợp',
  mascotExportAll: 'tải tất cả (12)',
  mascotExportOne: (name) => `tải ảnh ${name}`,
  mascotExportRendering: (done, total) => `đang kết xuất ${done}/${total}...`,
  mascotExportError: 'không thể kết xuất 3d trên thiết bị này.',

  startPlaying: 'Bắt đầu chơi',
  playWithFriends: 'Chơi với bạn bè',
  onlineComingSoon: 'Online sắp ra mắt',
  careerStats: (games, wins, kicks) => `${games} ván · ${wins} thắng · ${kicks} lần bắt quân`,
  muteOn: 'Bật âm thanh',
  muteOff: 'Tắt âm thanh',
  wakingServerTitle: 'Đang đánh thức máy chủ…',
  connectingRoomStatus: 'Đang kết nối phòng…',
  homeHint: 'Chạm vào từng ghế để đổi linh vật, rồi bấm Bắt đầu chơi',
  recordsButton: 'Thành tích',
  rulesButton: 'Luật chơi',

  modeTitle: 'Chọn cách chơi',
  modePickHint: 'Đấu với máy, hoặc chuyền tay 2–4 người trên cùng một thiết bị',
  modeVsAiTitle: 'Đấu với AI',
  modeVsAiDesc: 'Chọn số người, độ khó rồi vào trận',
  modeOnlineTitle: 'Phòng online',
  modeOnlineDesc: 'Chơi cùng bạn bè qua mã phòng (v1.1)',
  modeLocalTitle: 'Chơi cùng máy',
  modeQuickTitle: 'Chơi nhanh',
  modeQuickDesc: 'Vào trận ngay: 1 người + 1 bot',
  defaultDiceLabel: 'Luật xúc xắc mặc định',
  twoDiceTrad: '2 viên (cổ điển)',
  oneDice: '1 viên',
  botDifficultyLabel: 'Độ khó của bot',

  rulesTitle: 'Luật chơi',
  rulesClose: 'Đóng luật chơi',
  rulesSections: [
    {
      title: 'Bàn cờ',
      body: 'Vòng ngoài gồm 52 ô. Bốn ghế xuất phát ở ô 0, 13, 26, 39 và vào chuồng qua ô cổng 51, 12, 25, 38. Mỗi ô chỉ chứa một quân và không có ô an toàn.',
    },
    {
      title: 'Xuất quân',
      body: 'Một viên: ra 1 hoặc 6 để đưa quân từ chuồng ra ô xuất phát, và dùng hết lượt tung. Hai viên: ra 1, 6 hoặc đôi cũng xuất quân được.',
    },
    {
      title: 'Di chuyển',
      body: 'Quân đi theo vòng ngoài và không được nhảy qua quân khác. Dừng đúng ô có quân đối thủ là bắt — quân bị bắt quay về chuồng.',
    },
    {
      title: 'Vào chuồng',
      body: 'Quân phải dừng đúng ô cổng, sang lượt sau mới vào đường đích. Mỗi quân nhận một đích 6, 5, 4, 3 và không vượt nhau trong chuồng.',
    },
    {
      title: 'Xúc xắc',
      body: 'Một viên: ra 6 được tung tiếp, ba lần 6 liên tiếp thì mất lượt. Hai viên: cộng hoặc tách, ưu tiên chuỗi dài nhất; ra đôi hoặc cặp 1–6 được tung thêm, tối đa 3 lượt.',
    },
    {
      title: 'Kết thúc',
      body: `Ván dừng khi có người đưa đủ 4 quân về đích hoặc chạm giới hạn ${TURN_CAP} lượt. Chạm giới hạn thì người dẫn đầu thắng: xếp hạng theo số quân về đích, rồi đến điểm tiến độ.`,
    },
  ],

  recordsTitle: 'Thành tích & lịch sử',
  recordsTabProfile: 'Hồ sơ',
  recordsTabMatches: 'Ván gần đây',
  recordsGames: 'Số ván',
  recordsWins: 'Thắng',
  recordsWinRate: 'Tỉ lệ thắng',
  recordsKicks: 'Lần bắt quân',
  recordsProfileNote: 'Thành tích được lưu ngay trên thiết bị này.',
  recordsNoMatches: 'Chưa có ván nào',
  recordsNoMatchesHint: 'Hoàn thành một ván đấu để bắt đầu ghi lại hành trình của bạn.',
  recordsWin: 'Thắng',
  recordsLoss: 'Thua',
  recordsDraw: 'Hết lượt',
  recordsTurns: (turns) => `${turns} lượt`,
  recordsKicksInMatch: (kicks) => `${kicks} lần bắt quân`,

  onlineEntryTitle: 'Phòng online',
  onlineEntryBody: 'Chơi cùng bạn bè qua mã phòng sẽ có ở phiên bản v1.1 (Cloudflare Worker + Durable Object).',
  onlineEntryNote: 'Trong lúc chờ, bạn có thể chơi chuyền tay 2–4 người trên cùng một thiết bị.',

  setupTitle: 'Thiết lập ván',
  setupBot: 'Đấu với máy',
  setupLocal: 'Chơi cùng máy',
  playersLabel: 'Số người chơi',
  diceLabel: 'Xúc xắc',
  diceOne: '1 viên',
  diceOneDesc: 'Xuất quân khi ra 1 hoặc 6 · ra 6 được tung tiếp',
  diceTwo: '2 viên',
  diceTwoDesc: 'Có tổng và tách viên · thưởng khi bộ đôi hoặc cặp 1–6',
  botLevelLabel: 'Độ khó của bot',
  botCasual: 'Dễ',
  botSmart: 'Khó',
  botSeatTag: 'Bot',
  humanSeatTag: 'Người',
  seatLabel: (index) => `Ghế ${index + 1}`,
  startMatch: 'Bắt đầu',
  back: 'Quay lại',
  firstSeatLabel: 'Người đi trước',
  firstSeatRandom: 'Ngẫu nhiên',

  localSetupTitle: 'Chơi chung một thiết bị',
  playerCountLabel: 'Số người chơi',
  defaultPlayerHuman: (seatName) => `Người chơi ${seatName}`,
  defaultPlayerBot: (seatName) => `Máy ${seatName}`,
  defaultPlayerYou: (seatName) => `Bạn (${seatName})`,
  diceModeLabel: 'Chế độ xúc xắc',
  twoDiceShort: '2 Xúc xắc',
  ctrlHuman: 'Người',
  ctrlBot: 'Máy',
  ctrlOff: 'Tắt',
  needTwoTeams: 'Cần bật ít nhất 2 đội để bắt đầu ván đấu.',
  enter3dBoard: 'Vào bàn cờ 3D',
  turnHandoffToggleLabel: 'Màn hình chuyển lượt',
  turnHandoffToggleDesc: 'Che bàn cờ khi đổi lượt giữa hai người chơi trên cùng máy.',
  turnHandoffKicker: 'Chuyển thiết bị',
  turnHandoffTitle: (name) => `Đến lượt ${name}`,
  turnHandoffDesc: 'Chuyển máy cho người chơi tiếp theo rồi chạm nút để bắt đầu lượt.',
  turnHandoffReadyBtn: 'Tôi đã sẵn sàng',

  wakingServerDesc: 'Máy chủ miễn phí có thể cần khoảng 45–60 giây để khởi động lại sau khi ngủ. Vui lòng giữ màn hình này, yêu cầu sẽ tự động thử lại mà không tạo phòng trùng.',
  connConnecting: 'Đang kết nối',
  connConnected: 'Đã kết nối',
  connReconnecting: 'Đang nối lại',
  connDisconnected: 'Mất kết nối',
  defaultOnlinePlayer: 'Người chơi',
  wsConnectError: 'Không thể kết nối máy chủ phòng chơi.',
  displayNameLabel: 'Tên hiển thị của bạn',
  displayNamePlaceholder: 'Ví dụ: Minh Anh',
  roomCodePlaceholder: 'Mã hoặc dán link mời...',
  roomCodeAria: 'Nhập mã phòng hoặc dán link mời',
  pasteRoomCode: 'Dán mã',
  pasteFailedHint: 'Hãy chạm vào ô mã phòng rồi chọn Dán liên kết hoặc mã mời.',
  createRoom: 'Tạo phòng mới',
  joinRoom: 'Vào phòng',
  resumeSavedRoomBtn: (code) => `Vào lại phòng ${code}`,
  roomLookupMissing: 'Không tìm thấy phòng có mã này',
  roomLookupPlaying: 'Trận đấu đang diễn ra — vào làm khán giả hoặc nối lại chỗ cũ',
  roomLookupFound: (players, openSeats) =>
    `Phòng đang mở · ${players} người đã vào · còn ${openSeats} chỗ`,
  lobbyTitle: 'Phòng chờ trực tuyến',
  inviteCodeLabel: 'Mã phòng mời bạn bè',
  copiedCodeOnly: 'Đã chép mã',
  copyCodeOnly: 'Chép mã',
  copiedInvite: 'Đã chép link mời',
  copyInvite: 'Sao chép link mời',
  shareInviteNative: 'Chia sẻ',
  youTag: '(Bạn)',
  hostTag: 'Chủ phòng',
  lobbyPlayerReady: 'Đã sẵn sàng',
  lobbyPlayerNotReady: 'Chưa sẵn sàng',
  statusReconnecting: 'Đang nối lại',
  statusBot: 'Máy AI',
  statusClosed: 'Đóng',
  statusWaiting: 'Chờ người chơi',
  chooseSeat: 'Chọn',
  seatWaitShort: 'Chờ',
  seatBotShort: 'Máy',
  seatOffShort: 'Đóng',
  turnTimerLabel: 'Thời gian mỗi lượt',
  turnTimerSec: (s) => `${s} giây`,
  startingSeatLabel: 'Ghế đi trước',
  startingSeatRandom: 'Ngẫu nhiên',
  deleteRoomConfirmTitle: 'Xóa phòng chơi này cho tất cả mọi người?',
  cancelBtn: 'Hủy',
  deleteRoomConfirmBtn: 'Xác nhận xóa',
  deleteRoomBtn: 'Xóa phòng',
  lobbyNotReadyBtn: 'Hủy sẵn sàng',
  lobbyReadyBtn: 'Sẵn sàng',
  waitingForHost: 'Đang chờ chủ phòng nhấn Bắt đầu...',

  turnBanner: (seatName, characterName) => `Lượt ghế ${seatName} · ${characterName}`,
  rollButton: 'Tung xúc xắc',
  rollAgainButton: 'Tung thưởng',
  botThinking: 'Bot đang suy nghĩ…',
  chooseHorseHint: 'Chạm vào quân sáng để đi',
  chooseTargetHint: 'Chạm vào ô đích để di chuyển',
  shortcutHint: 'Phím tắt: R tung · 1–4 chọn quân · Enter xác nhận · Esc đóng',
  movesTitle: 'Nước đi hợp lệ',
  moveDeploy: 'Xuất quân',
  moveTrack: (steps) => `Đi ${steps} bước`,
  moveHomeEnter: 'Vào đường đích',
  moveHomeMove: 'Tiến trong đường đích',
  moveCapture: 'Bắt quân',
  moveFinish: 'Về đích',
  pickDieTitle: 'Chọn viên xúc xắc để dùng',
  dieAria: (value) => `Xúc xắc ${value}`,
  dieUsedAria: (value) => `Xúc xắc ${value} đã dùng`,
  progressTitle: 'Tiến độ',
  homePieces: (done) => `${done}/4 về đích`,
  menuButton: 'Tùy chọn',
  restartButton: 'Ván mới',
  homeButton: 'Màn hình chính',
  closeButton: 'Đóng',
  soundOn: 'Bật tiếng',
  soundOff: 'Tắt tiếng',
  cameraReset: 'Góc nhìn mặc định',
  zoomIn: 'Phóng to',
  zoomOut: 'Thu nhỏ',
  cameraLock: 'Khóa xoay bàn',

  victoryTitle: (winner) => `${winner} chiến thắng!`,
  victoryBotTitle: 'Bot chiến thắng!',
  rankingTitle: 'Xếp hạng',
  rankRow: (seat, character, done, points) => `${seat} · ${character} — ${done}/4 quân · ${points} điểm`,
  playAgain: 'Chơi lại',
  backHome: 'Về màn hình chính',
  drawTitle: `Hết ${TURN_CAP} lượt — đầu bảng hoà nhau`,

  leaveConfirmTitle: 'Rời ván đấu?',
  leaveConfirmBody: 'Tiến độ ván hiện tại sẽ mất.',
  cancel: 'Ở lại',
  confirm: 'Rời ván',

  backLabel: 'Quay lại',
  pieceAria: (characterName, seatName, horseNum) => `${characterName} (${seatName}) #${horseNum}`,
  rulesModalTitle: 'Luật chơi Zodiac Ludo',
  rulesCloseAria: 'Đóng luật chơi',
  rulesAcknowledge: 'Đã hiểu',

  pauseTitle: 'Tạm dừng',
  pauseModalTitle: 'Tạm dừng',
  pauseOnlineNote: 'Phòng trực tuyến vẫn tiếp tục khi bạn mở menu.',
  pauseLocalNote: 'Bạn có thể tiếp tục, chơi lại hoặc lưu ảnh bàn cờ.',
  resumeGame: 'Tiếp tục',
  restartGame: 'Chơi lại',
  backToLobby: 'Về phòng chờ',
  backToHome: 'Về trang chủ',
  exportBoardTitle: 'Lưu ảnh bàn cờ',
  exportBoardSaved: 'Đã lưu ảnh',
  quitOnlineConfirmTitle: 'Rời phòng trực tuyến?',
  quitOnlineConfirmDesc: 'Bot có thể tạm giữ ghế của bạn cho tới khi bạn quay lại.',
  quitOnlineConfirmBtn: 'Rời phòng',

  victoryKicker: 'Chiến thắng',
  victoryTurnLimitKicker: `Chạm giới hạn ${TURN_CAP} lượt · thắng theo xếp hạng`,
  victoryForfeitKicker: 'Kết thúc do bỏ cuộc',
  victoryDrawTitle: 'Hoà — hết giới hạn lượt',
  victoryWinner: (name) => `${name} thắng!`,
  victoryStatsTurns: (turns) => `${turns} lượt`,
  victoryStatsKicks: (kicks) => `${kicks} lần đá`,
  rankLabel: (rank) => `Hạng ${rank}`,
  rankTiedLabel: (rank) => `Đồng hạng ${rank}`,
  rankExcludedTag: 'Không xếp hạng',
  playerStandingsTitle: 'Xếp hạng người chơi',
  excludedBotsTitle: 'Bot (không xếp hạng)',
  finishedFirstTag: 'Về đích trước',
  victoryBotExcludedNote: 'Bot thắng ván — không tính vào bảng xếp hạng người chơi',
  groupForfeitedTag: 'Bỏ cuộc',
  shareResult: 'Chia sẻ',
  copiedResult: 'Đã chép',
  shareSummary: (winner, seatName, turns, kicks) =>
    `Zodiac Ludo: ${winner} (${seatName}) thắng sau ${turns} lượt (${kicks} lần đá)!`,

  replayButton: 'Xem lại',
  replayModalTitle: 'Xem lại ván đấu',
  replayCloseAria: 'Đóng xem lại',
  replayEmpty: 'Chưa có dữ liệu xem lại cho ván này.',
  replayStepLabel: (step, total) => `${step}/${total}`,
  replayPrev: 'Trước',
  replayNext: 'Sau',
  replayPlay: 'Phát',
  replayPause: 'Dừng',
  replayEventStart: 'Bắt đầu ván',
  replayEventRoll: (diceText) => `Tung được ${diceText}`,
  replayEventMove: 'Di chuyển quân',
  replayEventKick: 'Đá quân đối thủ!',
  replayEventFinish: 'Về chuồng!',
  replayEventSkip: 'Bỏ lượt',
  replayEventWin: 'Chiến thắng!',

  recordsModalTitle: 'Thành tích & lịch sử',
  recordsCloseAria: 'Đóng thành tích',
  recordsTabHistory: 'Lịch sử',
  recordsTabLeaderboard: 'Xếp hạng',
  recordsStatGames: 'Số ván',
  recordsStatWins: 'Thắng',
  recordsStatWinRate: 'Tỉ lệ',
  recordsStatKicks: 'Lần đá',
  recordsLocalStatsNote: 'Hồ sơ và lịch sử được lưu cục bộ trên thiết bị này. Chỉ các ván đấu Bot được tính vào tỉ lệ thắng cá nhân; ván chuyền tay vẫn được lưu trong lịch sử.',
  recordsSaveProfile: 'Lưu hồ sơ',
  recordsSavedNotice: 'Đã lưu hồ sơ',
  recordsHistoryGuestNote: 'Lưu tối đa 20 ván gần nhất trên thiết bị.',
  recordsHistoryEmpty: 'Chưa có ván đấu nào được lưu.',
  recordsWonBadge: 'Thắng',
  recordsLostBadge: 'Thua',
  recordsLocalBadge: 'Tại chỗ',
  recordsModeAi: 'Đấu Bot',
  recordsModeLocal: 'Chuyền tay',
  recordsModeOnline: 'Trực tuyến',
  recordsLeaderboardLocalHint: 'Bảng xếp hạng trực tuyến chưa được kết nối. Dưới đây là thành tích cục bộ trên thiết bị này.',
  recordsLeaderboardEmpty: 'Chơi một ván để ghi nhận thành tích đầu tiên.',
  recordsGuestHint: 'Chế độ cục bộ · lưu trên trình duyệt',
  recordsRefresh: 'Làm mới',

  turnLabel: (turns) => `Lượt ${turns}`,
  bonusRollBadge: 'Tung thêm',
  copiedShort: 'Đã chép',
  inviteShort: 'Mời',
  playingStatus: 'Đang đi',
  matchLogButton: 'Nhật ký ván',
  matchLogTitle: 'Nhật ký ván đấu',
  cameraLockTitle: 'Khoá góc nhìn',
  cameraUnlockTitle: 'Mở khoá góc nhìn',
  resetCameraTitle: 'Đặt lại góc nhìn',
  zoomInTitle: 'Phóng to',
  zoomOutTitle: 'Thu nhỏ',
  closedSeat: 'Đóng',
  roomInviteMobile: (code) => `Mời · ${code}`,
  reconnectingBanner: 'Đang kết nối lại...',
  emojiReactionsLabel: 'Biểu cảm nhanh',
  quickReactions: ['Hay quá!', 'Đá đẹp!', 'Suýt nữa!', 'Chơi lại nhé!'],
  chatReportAria: 'Báo cáo tin nhắn',
  chatPlaceholder: 'Nhập tin nhắn...',
  chatSendAria: 'Gửi tin nhắn',
  chatButton: 'Trò chuyện',
  dieFilterTitle: (value) => `Lọc nước đi bằng viên ${value}`,
  rollDiceBtn: 'Tung xúc xắc',
  takeControlBtn: 'Giành lại quyền',
  promptChooseCell: 'Chạm ô đích để đi',
  promptPickHorse: (diceText) => `Chọn ngựa (${diceText})`,
  promptNoMoves: 'Không có nước đi',
  promptBotThinking: (name) => `${name} đang nghĩ...`,
  promptWaitingPlayer: (name) => `Đợi ${name}...`,
  replayOnlineTitle: 'Xem lại ván online',
  replayOnlineUnavailable: 'Không thể tải replay ván này (hết hạn hoặc không có quyền).',
  accountButton: 'Tài khoản',
  accountGuest: 'Đang chơi khách',
  accountSignIn: 'Liên kết tài khoản',
  accountSignInGoogle: 'Đăng nhập với Google',
  accountSignInApple: 'Đăng nhập với Apple',
  accountSignedIn: 'Đã liên kết',
  accountSignOut: 'Đăng xuất',
  accountDelete: 'Xoá tài khoản',
  accountDeleteConfirm: 'Xoá tài khoản và dữ liệu cá nhân trong 30 ngày?',
  accountLinked: 'Đã giữ cài đặt, lịch sử và thành tích của bạn.',
  accountGuestLinkedElsewhere: 'Đã đăng nhập, nhưng dữ liệu khách trên máy này đang gắn với tài khoản khác nên không được gộp.',
  accountUnconfigured: 'Đăng nhập chưa được cấu hình trên máy chủ.',
  accountErrorPopupBlocked: 'Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép popup cho trang này rồi thử lại.',
  accountErrorTimeout: 'Hết thời gian chờ đăng nhập. Vui lòng thử lại.',
  accountErrorNetwork: 'Không kết nối được máy chủ đăng nhập. Kiểm tra mạng rồi thử lại.',
  accountErrorToken: 'Không thể hoàn tất đăng nhập. Vui lòng thử lại.',
  leaderboardGlobalTitle: 'Bảng xếp hạng chính thức',
  leaderboardMinGames: (n) => `Cần tối thiểu ${n} ván đủ điều kiện`,
  leaderboardEmpty: 'Chưa có người chơi đủ điều kiện hiển thị.',
  leaderboardLoading: 'Đang tải bảng xếp hạng...',
  leaderboardRank: 'Hạng',
  leaderboardPoints: 'Điểm',
};

const en: I18nStrings = {
  brandTitle: 'Zodiac Ludo',
  brandSubtitle: 'The 12 zodiac race',
  bootImageAlt: 'Zodiac Ludo board floating in space',
  bootReady: 'Ready to race',
  bootLoading: 'Lighting up the cosmos…',
  bootEnter: 'Enter',
  bootAutoDismissPaused: 'Paused · release to continue',
  webglErrorTitle: '3D is not available',
  webglErrorDesc: 'Enable WebGL or try another browser to see the 3D board.',

  characterSelectorTitle: 'Pick a mascot for each seat',
  characterPickerTitle: (seatName) => `Pick a mascot for the ${seatName} seat`,
  characterPickerHint: 'Zodiac mascots are cosmetic — rules never change',
  characterCloseAria: 'Close mascot picker',
  zodiacTakenLabel: 'Taken',
  characterNames: CHARACTER_NAMES.en,
  characterTaglines: CHARACTER_TAGLINES.en,
  seatNames: SEAT_NAMES.en,
  seatShortNames: SEAT_SHORT.en,

  homeTagline: 'A little horse race, a lot of fun',
  modeBot: 'Play vs Bot',
  modeBotDesc: '1 player + bots, fully offline',
  modeLocal: 'Pass & Play',
  modeLocalDesc: '2–4 players, one device',
  modeOnline: 'Online room',
  modeOnlineSoon: 'Coming soon',
  homeFootnote: 'No account needed · One tap to move',
  languageLabel: 'Language',
  settingsButton: 'settings',
  installAppButton: 'install app',
  installAppIosTitle: 'install on iphone / ipad',
  installAppIosSteps: '1. tap the share button in safari. 2. scroll down and tap add to home screen.',
  installAppClose: 'close',
  mascotExportButton: 'export 3d mascots',
  mascotExportTitle: 'export 3d mascots',
  mascotExportHint: 'transparent pngs for all 12 mascots in the chosen team color.',
  mascotExportSheet: 'download sheet',
  mascotExportAll: 'download all (12)',
  mascotExportOne: (name) => `download ${name}`,
  mascotExportRendering: (done, total) => `rendering ${done}/${total}...`,
  mascotExportError: 'could not render 3d snapshots on this device.',

  startPlaying: 'Start playing',
  playWithFriends: 'Play with friends',
  onlineComingSoon: 'Online soon',
  careerStats: (games, wins, kicks) => `${games} games · ${wins} wins · ${kicks} captures`,
  muteOn: 'Turn sound on',
  muteOff: 'Turn sound off',
  wakingServerTitle: 'Waking the server…',
  connectingRoomStatus: 'Connecting to room…',
  homeHint: 'Tap a seat to change its mascot, then hit Start playing',
  recordsButton: 'Records',
  rulesButton: 'Rules',

  modeTitle: 'Pick a way to play',
  modePickHint: 'Race the bot, or pass the device between 2–4 friends',
  modeVsAiTitle: 'Play vs AI',
  modeVsAiDesc: 'Pick seats and difficulty, then race',
  modeOnlineTitle: 'Online room',
  modeOnlineDesc: 'Race friends with a room code (v1.1)',
  modeLocalTitle: 'Pass & play',
  modeQuickTitle: 'Quick play',
  modeQuickDesc: 'Jump straight into a 1v1 bot match',
  defaultDiceLabel: 'Default dice rule',
  twoDiceTrad: '2 dice (classic)',
  oneDice: '1 die',
  botDifficultyLabel: 'Bot difficulty',

  rulesTitle: 'How to play',
  rulesClose: 'Close rules',
  rulesSections: [
    {
      title: 'The board',
      body: 'The outer ring has 52 cells. The four seats start at 0, 13, 26 and 39, and enter home through gates 51, 12, 25 and 38. One piece per cell, and no safe cells.',
    },
    {
      title: 'Deploying',
      body: 'One die: roll 1 or 6 to bring a piece out to your start cell, and the whole roll is consumed. Two dice: 1, 6 or doubles also deploy.',
    },
    {
      title: 'Moving',
      body: 'Pieces travel along the ring and may not jump over any piece. Landing on an opponent sends that piece back to its stable.',
    },
    {
      title: 'Going home',
      body: 'You must stop exactly on the gate cell, then enter the home lane on a later roll. Targets are assigned 6, 5, 4 and 3, and pieces cannot overtake inside.',
    },
    {
      title: 'Dice rules',
      body: 'One die: a 6 grants an extra roll, three 6s in a row lose the turn. Two dice: sum or split, longest chain wins; doubles or a 1–6 pair grant a bonus roll, capped at 3 rolls per turn.',
    },
    {
      title: 'Ending a match',
      body: `The match ends when someone brings all 4 pieces home or the ${TURN_CAP}-turn cap is reached. At the cap the standings leader wins: pieces home first, then progress points.`,
    },
  ],

  recordsTitle: 'Records & history',
  recordsTabProfile: 'Profile',
  recordsTabMatches: 'Recent matches',
  recordsGames: 'Games',
  recordsWins: 'Wins',
  recordsWinRate: 'Win rate',
  recordsKicks: 'Captures',
  recordsProfileNote: 'Your stats are stored on this device only.',
  recordsNoMatches: 'No matches yet',
  recordsNoMatchesHint: 'Finish a match to start tracking your journey.',
  recordsWin: 'Win',
  recordsLoss: 'Loss',
  recordsDraw: 'Turn cap',
  recordsTurns: (turns) => `${turns} turns`,
  recordsKicksInMatch: (kicks) => `${kicks} captures`,

  onlineEntryTitle: 'Online rooms',
  onlineEntryBody: 'Playing friends by room code ships in v1.1 (Cloudflare Worker + Durable Object).',
  onlineEntryNote: 'Until then you can pass the device between 2–4 players locally.',

  setupTitle: 'Match setup',
  setupBot: 'Play vs Bot',
  setupLocal: 'Pass & Play',
  playersLabel: 'Players',
  diceLabel: 'Dice',
  diceOne: 'One die',
  diceOneDesc: 'Deploy on 1 or 6 · rolling 6 grants another roll',
  diceTwo: 'Two dice',
  diceTwoDesc: 'Sum or split · bonus on doubles or a 1–6 pair',
  botLevelLabel: 'Bot difficulty',
  botCasual: 'Casual',
  botSmart: 'Smart',
  botSeatTag: 'Bot',
  humanSeatTag: 'Human',
  seatLabel: (index) => `Seat ${index + 1}`,
  startMatch: 'Start match',
  back: 'Back',
  firstSeatLabel: 'First to play',
  firstSeatRandom: 'Random',

  localSetupTitle: 'Pass & Play (Same Device)',
  playerCountLabel: 'Players',
  defaultPlayerHuman: (seatName) => `Player ${seatName}`,
  defaultPlayerBot: (seatName) => `Bot ${seatName}`,
  defaultPlayerYou: (seatName) => `You (${seatName})`,
  diceModeLabel: 'Dice Mode',
  twoDiceShort: '2 Dice',
  ctrlHuman: 'Human',
  ctrlBot: 'Bot',
  ctrlOff: 'Off',
  needTwoTeams: 'Enable at least 2 teams to start the match.',
  enter3dBoard: 'Enter 3D Board',
  turnHandoffToggleLabel: 'Turn handoff screen',
  turnHandoffToggleDesc: 'Mask the board when switching between players on one device.',
  turnHandoffKicker: 'Pass the device',
  turnHandoffTitle: (name) => `${name}'s Turn`,
  turnHandoffDesc: 'Hand the device to the next player, then tap when ready.',
  turnHandoffReadyBtn: 'Start My Turn',

  wakingServerDesc: 'The free backend may take 45–60 seconds to wake after inactivity. Please wait — retries run automatically without creating duplicate rooms.',
  connConnecting: 'Connecting',
  connConnected: 'Connected',
  connReconnecting: 'Reconnecting',
  connDisconnected: 'Disconnected',
  defaultOnlinePlayer: 'Player',
  wsConnectError: 'Unable to connect to the game server.',
  displayNameLabel: 'Your Display Name',
  displayNamePlaceholder: 'e.g. Alex',
  roomCodePlaceholder: 'Room code or invite link...',
  roomCodeAria: 'Enter room code or paste invite link',
  pasteRoomCode: 'Paste',
  pasteFailedHint: 'Tap the room code field and paste your invite link or code.',
  createRoom: 'Create Room',
  joinRoom: 'Join',
  resumeSavedRoomBtn: (code) => `Rejoin Room ${code}`,
  roomLookupMissing: 'No room found with this code',
  roomLookupPlaying: 'Match in progress — join as spectator or reconnect',
  roomLookupFound: (players, openSeats) =>
    `Room open · ${players} joined · ${openSeats} seats available`,
  lobbyTitle: 'Online Room Lobby',
  inviteCodeLabel: 'Invite Code for Friends',
  copiedCodeOnly: 'Code Copied',
  copyCodeOnly: 'Copy Code',
  copiedInvite: 'Invite Copied',
  copyInvite: 'Copy Invite Link',
  shareInviteNative: 'Share',
  youTag: '(You)',
  hostTag: 'Host',
  lobbyPlayerReady: 'Ready',
  lobbyPlayerNotReady: 'Not ready',
  statusReconnecting: 'Reconnecting',
  statusBot: 'AI Bot',
  statusClosed: 'Closed',
  statusWaiting: 'Open Seat',
  chooseSeat: 'Claim',
  seatWaitShort: 'Open',
  seatBotShort: 'Bot',
  seatOffShort: 'Off',
  turnTimerLabel: 'Turn timer',
  turnTimerSec: (s) => `${s}s`,
  startingSeatLabel: 'First turn',
  startingSeatRandom: 'Random',
  deleteRoomConfirmTitle: 'Close and delete this room for everyone?',
  cancelBtn: 'Cancel',
  deleteRoomConfirmBtn: 'Delete Room',
  deleteRoomBtn: 'Delete Room',
  lobbyNotReadyBtn: 'Not Ready',
  lobbyReadyBtn: 'Ready',
  waitingForHost: 'Waiting for the room host to start...',

  turnBanner: (seatName, characterName) => `${seatName} seat · ${characterName}'s turn`,
  rollButton: 'Roll dice',
  rollAgainButton: 'Bonus roll',
  botThinking: 'Bot is thinking…',
  chooseHorseHint: 'Tap a glowing piece to move it',
  chooseTargetHint: 'Tap a target pad to move',
  shortcutHint: 'Keys: R roll · 1–4 pick piece · Enter confirm · Esc close',
  movesTitle: 'Legal moves',
  moveDeploy: 'Deploy',
  moveTrack: (steps) => `Move ${steps} steps`,
  moveHomeEnter: 'Enter home lane',
  moveHomeMove: 'Advance in home lane',
  moveCapture: 'Capture',
  moveFinish: 'Finish',
  pickDieTitle: 'Pick which die to use',
  dieAria: (value) => `Die ${value}`,
  dieUsedAria: (value) => `Die ${value} used`,
  progressTitle: 'Progress',
  homePieces: (done) => `${done}/4 home`,
  menuButton: 'Options',
  restartButton: 'New match',
  homeButton: 'Main menu',
  closeButton: 'Close',
  soundOn: 'Sound on',
  soundOff: 'Sound off',
  cameraReset: 'Reset camera',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  cameraLock: 'Lock rotation',

  victoryTitle: (winner) => `${winner} wins!`,
  victoryBotTitle: 'The bot wins!',
  rankingTitle: 'Final standings',
  rankRow: (seat, character, done, points) => `${seat} · ${character} — ${done}/4 home · ${points} pts`,
  playAgain: 'Play again',
  backHome: 'Main menu',
  drawTitle: `Turn cap reached — tied at the top`,

  leaveConfirmTitle: 'Leave the match?',
  leaveConfirmBody: 'Current match progress will be lost.',
  cancel: 'Stay',
  confirm: 'Leave',

  backLabel: 'Back',
  pieceAria: (characterName, seatName, horseNum) => `${characterName} (${seatName}) #${horseNum}`,
  rulesModalTitle: 'Zodiac Ludo Rules',
  rulesCloseAria: 'Close rules',
  rulesAcknowledge: 'Got it',

  pauseTitle: 'Pause',
  pauseModalTitle: 'Paused',
  pauseOnlineNote: 'The online match keeps running while this menu is open.',
  pauseLocalNote: 'Resume, restart, or save a snapshot of the board.',
  resumeGame: 'Resume',
  restartGame: 'Restart',
  backToLobby: 'Back to lobby',
  backToHome: 'Back to home',
  exportBoardTitle: 'Save board photo',
  exportBoardSaved: 'Saved!',
  quitOnlineConfirmTitle: 'Leave online room?',
  quitOnlineConfirmDesc: 'A bot may hold your seat until you return.',
  quitOnlineConfirmBtn: 'Leave room',

  victoryKicker: 'Victory',
  victoryTurnLimitKicker: `${TURN_CAP}-turn limit · decided by standings`,
  victoryForfeitKicker: 'Ended by forfeit',
  victoryDrawTitle: 'Draw — turn limit reached',
  victoryWinner: (name) => `${name} wins!`,
  victoryStatsTurns: (turns) => `${turns} turns`,
  victoryStatsKicks: (kicks) => `${kicks} kicks`,
  rankLabel: (rank) => `Rank #${rank}`,
  rankTiedLabel: (rank) => `Tied #${rank}`,
  rankExcludedTag: 'Unranked',
  playerStandingsTitle: 'Player standings',
  excludedBotsTitle: 'Bots (unranked)',
  finishedFirstTag: 'Finished first',
  victoryBotExcludedNote: 'Bot won the race — excluded from player rankings',
  groupForfeitedTag: 'Forfeited',
  shareResult: 'Share',
  copiedResult: 'Copied',
  shareSummary: (winner, seatName, turns, kicks) =>
    `Zodiac Ludo: ${winner} (${seatName}) won in ${turns} turns (${kicks} kicks)!`,

  replayButton: 'Replay',
  replayModalTitle: 'Match Replay',
  replayCloseAria: 'Close replay',
  replayEmpty: 'No replay data saved for this match.',
  replayStepLabel: (step, total) => `${step}/${total}`,
  replayPrev: 'Prev',
  replayNext: 'Next',
  replayPlay: 'Play',
  replayPause: 'Pause',
  replayEventStart: 'Match started',
  replayEventRoll: (diceText) => `Rolled ${diceText}`,
  replayEventMove: 'Moved a piece',
  replayEventKick: 'Captured an opponent!',
  replayEventFinish: 'Reached home!',
  replayEventSkip: 'Skipped turn',
  replayEventWin: 'Victory!',

  recordsModalTitle: 'Records & History',
  recordsCloseAria: 'Close records',
  recordsTabHistory: 'History',
  recordsTabLeaderboard: 'Leaderboard',
  recordsStatGames: 'Games',
  recordsStatWins: 'Wins',
  recordsStatWinRate: 'Win rate',
  recordsStatKicks: 'Kicks',
  recordsLocalStatsNote: 'Stats and history are stored locally on this device. Only Bot matches count toward personal stats; pass-and-play matches stay in history.',
  recordsSaveProfile: 'Save profile',
  recordsSavedNotice: 'Profile saved',
  recordsHistoryGuestNote: 'Up to 20 recent matches stored on this device.',
  recordsHistoryEmpty: 'No matches recorded yet.',
  recordsWonBadge: 'Win',
  recordsLostBadge: 'Loss',
  recordsLocalBadge: 'Local',
  recordsModeAi: 'vs Bot',
  recordsModeLocal: 'Pass & Play',
  recordsModeOnline: 'Online',
  recordsLeaderboardLocalHint: 'Online leaderboard is not connected. Showing local stats on this device.',
  recordsLeaderboardEmpty: 'Finish a match to record your first entry.',
  recordsGuestHint: 'Local mode · saved in browser',
  recordsRefresh: 'Refresh',

  turnLabel: (turns) => `Turn ${turns}`,
  bonusRollBadge: 'Bonus roll',
  copiedShort: 'Copied',
  inviteShort: 'Invite',
  playingStatus: 'Active',
  matchLogButton: 'Match log',
  matchLogTitle: 'Match Log',
  cameraLockTitle: 'Lock camera',
  cameraUnlockTitle: 'Unlock camera',
  resetCameraTitle: 'Reset camera',
  zoomInTitle: 'Zoom in',
  zoomOutTitle: 'Zoom out',
  closedSeat: 'Closed',
  roomInviteMobile: (code) => `Invite · ${code}`,
  reconnectingBanner: 'Reconnecting...',
  emojiReactionsLabel: 'Quick reactions',
  quickReactions: ['Nice!', 'Ouch!', 'So close!', 'Rematch!'],
  chatReportAria: 'Report message',
  chatPlaceholder: 'Send a message...',
  chatSendAria: 'Send message',
  chatButton: 'Chat',
  dieFilterTitle: (value) => `Filter moves by die ${value}`,
  rollDiceBtn: 'Roll dice',
  takeControlBtn: 'Take control',
  promptChooseCell: 'Tap a target cell to move',
  promptPickHorse: (diceText) => `Pick a piece (${diceText})`,
  promptNoMoves: 'No legal moves',
  promptBotThinking: (name) => `${name} thinking...`,
  promptWaitingPlayer: (name) => `Waiting for ${name}...`,
  replayOnlineTitle: 'Online match replay',
  replayOnlineUnavailable: 'Replay unavailable (expired or not authorized).',
  accountButton: 'Account',
  accountGuest: 'Playing as guest',
  accountSignIn: 'Link account',
  accountSignInGoogle: 'Sign in with Google',
  accountSignInApple: 'Sign in with Apple',
  accountSignedIn: 'Linked',
  accountSignOut: 'Sign out',
  accountDelete: 'Delete account',
  accountDeleteConfirm: 'Delete your account and personal data within 30 days?',
  accountLinked: 'Your settings, history and achievements were kept.',
  accountGuestLinkedElsewhere: 'Signed in, but this device is already linked to another account so its guest data was not merged.',
  accountUnconfigured: 'Sign-in is not configured on the server.',
  accountErrorPopupBlocked: 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
  accountErrorTimeout: 'Sign-in timed out. Please try again.',
  accountErrorNetwork: 'Could not reach the sign-in server. Check your connection and try again.',
  accountErrorToken: 'Could not finish signing in. Please try again.',
  leaderboardGlobalTitle: 'Official leaderboard',
  leaderboardMinGames: (n) => `Requires at least ${n} rated games`,
  leaderboardEmpty: 'No eligible players yet.',
  leaderboardLoading: 'Loading leaderboard...',
  leaderboardRank: 'Rank',
  leaderboardPoints: 'Points',
};

const ru: I18nStrings = {
  brandTitle: 'Zodiac Ludo',
  brandSubtitle: 'Гонка 12 знаков зодиака',
  bootImageAlt: 'Игровое поле Zodiac Ludo в космосе',
  bootReady: 'Готовы к гонке',
  bootLoading: 'Зажигаем космос…',
  bootEnter: 'Войти',
  bootAutoDismissPaused: 'Пауза · отпустите, чтобы продолжить',
  webglErrorTitle: '3D недоступно',
  webglErrorDesc: 'Включите WebGL или откройте другой браузер, чтобы увидеть 3D-поле.',

  characterSelectorTitle: 'Выберите талисман для каждого места',
  characterPickerTitle: (seatName) => `Талисман для места «${seatName}»`,
  characterPickerHint: 'Зодиакальные талисманы — только внешний вид, правила не меняются',
  characterCloseAria: 'Закрыть выбор талисмана',
  zodiacTakenLabel: 'Занят',
  characterNames: CHARACTER_NAMES.ru,
  characterTaglines: CHARACTER_TAGLINES.ru,
  seatNames: SEAT_NAMES.ru,
  seatShortNames: SEAT_SHORT.ru,

  homeTagline: 'Маленькие скачки — большое веселье',
  modeBot: 'Игра с ботом',
  modeBotDesc: '1 игрок + боты, офлайн',
  modeLocal: 'На одном устройстве',
  modeLocalDesc: '2–4 игрока по очереди',
  modeOnline: 'Онлайн-комната',
  modeOnlineSoon: 'Скоро',
  homeFootnote: 'Без аккаунта · Одно касание — ход',
  languageLabel: 'Язык',
  settingsButton: 'настройки',
  installAppButton: 'установить приложение',
  installAppIosTitle: 'установка на iphone / ipad',
  installAppIosSteps: '1. нажмите «поделиться» в safari. 2. выберите «на экран домой».',
  installAppClose: 'закрыть',
  mascotExportButton: 'экспорт 3d фигурок',
  mascotExportTitle: 'экспорт 3d фигурок',
  mascotExportHint: 'прозрачные png для всех 12 фигурок выбранного цвета.',
  mascotExportSheet: 'скачать коллаж',
  mascotExportAll: 'скачать все (12)',
  mascotExportOne: (name) => `скачать ${name}`,
  mascotExportRendering: (done, total) => `рендер ${done}/${total}...`,
  mascotExportError: 'не удалось отрендерить 3d на этом устройстве.',

  startPlaying: 'Начать игру',
  playWithFriends: 'Играть с друзьями',
  onlineComingSoon: 'Онлайн скоро',
  careerStats: (games, wins, kicks) => `${games} матчей · ${wins} побед · ${kicks} съест.`,
  muteOn: 'Включить звук',
  muteOff: 'Выключить звук',
  wakingServerTitle: 'Будим сервер…',
  connectingRoomStatus: 'Подключение к комнате…',
  homeHint: 'Нажмите на место, чтобы сменить маскота, затем «Начать игру»',
  recordsButton: 'Рекорды',
  rulesButton: 'Правила',

  modeTitle: 'Выберите режим',
  modePickHint: 'Скачки с ботом или 2–4 игрока по очереди на одном устройстве',
  modeVsAiTitle: 'Игра с ИИ',
  modeVsAiDesc: 'Выберите состав и сложность — и в бой',
  modeOnlineTitle: 'Онлайн-комната',
  modeOnlineDesc: 'Игра с друзьями по коду комнаты (v1.1)',
  modeLocalTitle: 'На одном устройстве',
  modeQuickTitle: 'Быстрая игра',
  modeQuickDesc: 'Сразу матч 1 на 1 с ботом',
  defaultDiceLabel: 'Правило костей по умолчанию',
  twoDiceTrad: '2 кости (классика)',
  oneDice: '1 кость',
  botDifficultyLabel: 'Сложность бота',

  rulesTitle: 'Правила игры',
  rulesClose: 'Закрыть правила',
  rulesSections: [
    {
      title: 'Поле',
      body: 'Внешнее кольцо состоит из 52 клеток. Четыре места стартуют с 0, 13, 26 и 39, а входят домой через ворота 51, 12, 25 и 38. На клетке — одна фишка, безопасных клеток нет.',
    },
    {
      title: 'Вывод фишек',
      body: 'Одна кость: выпало 1 или 6 — фишка выходит на стартовую клетку, бросок расходуется целиком. Две кости: 1, 6 или дубль тоже выводят фишку.',
    },
    {
      title: 'Ход',
      body: 'Фишки идут по кольцу и не могут перепрыгивать другие фишки. Остановка на клетке соперника съедает его фишку — она возвращается в стойло.',
    },
    {
      title: 'Вход домой',
      body: 'Нужно встать точно на клетку ворот, а войти в домашний коридор можно только следующим броском. Цели распределяются 6, 5, 4, 3, обгонять внутри нельзя.',
    },
    {
      title: 'Кости',
      body: 'Одна кость: 6 даёт дополнительный бросок, три шестёрки подряд отнимают ход. Две кости: сумма или разделение, приоритет у самой длинной цепочки; дубль или пара 1–6 дают бонусный бросок, максимум 3 броска за ход.',
    },
    {
      title: 'Конец матча',
      body: `Матч заканчивается, когда кто-то приведёт все 4 фишки домой, или по лимиту в ${TURN_CAP} ходов. При лимите побеждает лидер таблицы: сначала фишки дома, затем очки прогресса.`,
    },
  ],

  recordsTitle: 'Рекорды и история',
  recordsTabProfile: 'Профиль',
  recordsTabMatches: 'Последние матчи',
  recordsGames: 'Матчи',
  recordsWins: 'Победы',
  recordsWinRate: 'Процент побед',
  recordsKicks: 'Съеденные фишки',
  recordsProfileNote: 'Статистика хранится только на этом устройстве.',
  recordsNoMatches: 'Матчей пока нет',
  recordsNoMatchesHint: 'Завершите матч, чтобы начать свою историю.',
  recordsWin: 'Победа',
  recordsLoss: 'Поражение',
  recordsDraw: 'Лимит ходов',
  recordsTurns: (turns) => `${turns} ходов`,
  recordsKicksInMatch: (kicks) => `${kicks} съест.`,

  onlineEntryTitle: 'Онлайн-комнаты',
  onlineEntryBody: 'Игра с друзьями по коду комнаты появится в версии v1.1 (Cloudflare Worker + Durable Object).',
  onlineEntryNote: 'Пока что можно играть вчетвером по очереди на одном устройстве.',

  setupTitle: 'Настройка матча',
  setupBot: 'Игра с ботом',
  setupLocal: 'На одном устройстве',
  playersLabel: 'Игроки',
  diceLabel: 'Кости',
  diceOne: 'Одна кость',
  diceOneDesc: 'Выход на 1 или 6 · 6 даёт дополнительный бросок',
  diceTwo: 'Две кости',
  diceTwoDesc: 'Сумма или раздельно · бонус за дубль или пару 1–6',
  botLevelLabel: 'Сложность бота',
  botCasual: 'Легко',
  botSmart: 'Сложно',
  botSeatTag: 'Бот',
  humanSeatTag: 'Игрок',
  seatLabel: (index) => `Место ${index + 1}`,
  startMatch: 'Начать',
  back: 'Назад',
  firstSeatLabel: 'Первый ход',
  firstSeatRandom: 'Случайно',

  localSetupTitle: 'На одном устройстве',
  playerCountLabel: 'Число игроков',
  defaultPlayerHuman: (seatName) => `Игрок ${seatName}`,
  defaultPlayerBot: (seatName) => `Бот ${seatName}`,
  defaultPlayerYou: (seatName) => `Вы (${seatName})`,
  diceModeLabel: 'Кубики',
  twoDiceShort: '2 кубика',
  ctrlHuman: 'Игрок',
  ctrlBot: 'Бот',
  ctrlOff: 'Выкл',
  needTwoTeams: 'Включите минимум 2 команды для начала игры.',
  enter3dBoard: 'На 3D-доску',
  turnHandoffToggleLabel: 'Экран передачи хода',
  turnHandoffToggleDesc: 'Скрывает доску при смене игрока на одном устройстве.',
  turnHandoffKicker: 'Передайте устройство',
  turnHandoffTitle: (name) => `Ход игрока: ${name}`,
  turnHandoffDesc: 'Передайте устройство следующему игроку и нажмите, чтобы начать ход.',
  turnHandoffReadyBtn: 'Я готов',

  wakingServerDesc: 'Бесплатный сервер может просыпаться до 45–60 секунд после простоя. Подождите немного — запрос повторится автоматически без дублирования комнаты.',
  connConnecting: 'Подключение',
  connConnected: 'Подключено',
  connReconnecting: 'Переподключение',
  connDisconnected: 'Отключено',
  defaultOnlinePlayer: 'Игрок',
  wsConnectError: 'Не удалось подключиться к игровому серверу.',
  displayNameLabel: 'Ваше имя',
  displayNamePlaceholder: 'Например: Анна',
  roomCodePlaceholder: 'Код или ссылка...',
  roomCodeAria: 'Введите код или вставьте ссылку комнаты',
  pasteRoomCode: 'Вставить',
  pasteFailedHint: 'Нажмите на поле ввода и вставьте код или ссылку приглашения.',
  createRoom: 'Создать комнату',
  joinRoom: 'Войти',
  resumeSavedRoomBtn: (code) => `Вернуться в комнату ${code}`,
  roomLookupMissing: 'Комната с таким кодом не найдена',
  roomLookupPlaying: 'Матч уже идёт — можно войти зрителем или переподключиться',
  roomLookupFound: (players, openSeats) =>
    `Комната открыта · игроков: ${players} · мест: ${openSeats}`,
  lobbyTitle: 'Комната ожидания',
  inviteCodeLabel: 'Код комнаты для друзей',
  copiedCodeOnly: 'Скопирован',
  copyCodeOnly: 'Код',
  copiedInvite: 'Ссылка скопирована',
  copyInvite: 'Копировать ссылку',
  shareInviteNative: 'Поделиться',
  youTag: '(Вы)',
  hostTag: 'Хост',
  lobbyPlayerReady: 'Готов',
  lobbyPlayerNotReady: 'Не готов',
  statusReconnecting: 'Переподключение',
  statusBot: 'ИИ-бот',
  statusClosed: 'Закрыто',
  statusWaiting: 'Ожидание игрока',
  chooseSeat: 'Выбрать',
  seatWaitShort: 'Своб.',
  seatBotShort: 'Бот',
  seatOffShort: 'Выкл',
  turnTimerLabel: 'Время на ход',
  turnTimerSec: (s) => `${s} сек`,
  startingSeatLabel: 'Первый ход',
  startingSeatRandom: 'Случайно',
  deleteRoomConfirmTitle: 'Удалить эту комнату для всех игроков?',
  cancelBtn: 'Отмена',
  deleteRoomConfirmBtn: 'Да, удалить',
  deleteRoomBtn: 'Удалить комнату',
  lobbyNotReadyBtn: 'Не готов',
  lobbyReadyBtn: 'Готов',
  waitingForHost: 'Ожидание старта от создателя комнаты...',

  turnBanner: (seatName, characterName) => `Место «${seatName}» · ход ${characterName}`,
  rollButton: 'Бросить кости',
  rollAgainButton: 'Бонусный бросок',
  botThinking: 'Бот думает…',
  chooseHorseHint: 'Нажмите на светящуюся фишку',
  chooseTargetHint: 'Нажмите на клетку назначения',
  shortcutHint: 'Клавиши: R — бросок · 1–4 — фишка · Enter — подтвердить · Esc — закрыть',
  movesTitle: 'Доступные ходы',
  moveDeploy: 'Вывести фишку',
  moveTrack: (steps) => `Пройти ${steps}`,
  moveHomeEnter: 'Войти в коридор',
  moveHomeMove: 'Идти по коридору',
  moveCapture: 'Съесть фишку',
  moveFinish: 'Финиш',
  pickDieTitle: 'Выберите кость',
  dieAria: (value) => `Кость ${value}`,
  dieUsedAria: (value) => `Кость ${value} использована`,
  progressTitle: 'Прогресс',
  homePieces: (done) => `${done}/4 дома`,
  menuButton: 'Меню',
  restartButton: 'Новый матч',
  homeButton: 'Главное меню',
  closeButton: 'Закрыть',
  soundOn: 'Звук включён',
  soundOff: 'Звук выключен',
  cameraReset: 'Сбросить камеру',
  zoomIn: 'Приблизить',
  zoomOut: 'Отдалить',
  cameraLock: 'Заблокировать вращение',

  victoryTitle: (winner) => `${winner} побеждает!`,
  victoryBotTitle: 'Бот побеждает!',
  rankingTitle: 'Итоги',
  rankRow: (seat, character, done, points) => `${seat} · ${character} — ${done}/4 дома · ${points} очк.`,
  playAgain: 'Ещё раз',
  backHome: 'В главное меню',
  drawTitle: `Лимит ходов — ничья на первом месте`,

  leaveConfirmTitle: 'Выйти из матча?',
  leaveConfirmBody: 'Прогресс текущего матча будет потерян.',
  cancel: 'Остаться',
  confirm: 'Выйти',

  backLabel: 'Назад',
  pieceAria: (characterName, seatName, horseNum) => `${characterName} (${seatName}) #${horseNum}`,
  rulesModalTitle: 'Правила Zodiac Ludo',
  rulesCloseAria: 'Закрыть правила',
  rulesAcknowledge: 'Понятно',

  pauseTitle: 'Пауза',
  pauseModalTitle: 'Пауза',
  pauseOnlineNote: 'Онлайн-матч продолжается, пока открыто меню.',
  pauseLocalNote: 'Можно продолжить, начать заново или сохранить снимок поля.',
  resumeGame: 'Продолжить',
  restartGame: 'Заново',
  backToLobby: 'В лобби',
  backToHome: 'На главную',
  exportBoardTitle: 'Сохранить фото поля',
  exportBoardSaved: 'Сохранено!',
  quitOnlineConfirmTitle: 'Выйти из онлайн-комнаты?',
  quitOnlineConfirmDesc: 'Бот может занять ваше место до возвращения.',
  quitOnlineConfirmBtn: 'Покинуть',

  victoryKicker: 'Победа',
  victoryTurnLimitKicker: `Лимит ${TURN_CAP} ходов · по таблице`,
  victoryForfeitKicker: 'Победа из-за выхода',
  victoryDrawTitle: 'Ничья — лимит ходов',
  victoryWinner: (name) => `${name} побеждает!`,
  victoryStatsTurns: (turns) => `${turns} ход.`,
  victoryStatsKicks: (kicks) => `${kicks} срубл.`,
  rankLabel: (rank) => `Место ${rank}`,
  rankTiedLabel: (rank) => `Ничья · ${rank}`,
  rankExcludedTag: 'Вне рейтинга',
  playerStandingsTitle: 'Рейтинг игроков',
  excludedBotsTitle: 'Боты (вне рейтинга)',
  finishedFirstTag: 'Финишировал первым',
  victoryBotExcludedNote: 'Бот победил — не учитывается в рейтинге игроков',
  groupForfeitedTag: 'Выбыл',
  shareResult: 'Поделиться',
  copiedResult: 'Скопировано',
  shareSummary: (winner, seatName, turns, kicks) =>
    `Zodiac Ludo: ${winner} (${seatName}) победил за ${turns} ход. (${kicks} срубл.)!`,

  replayButton: 'Повтор',
  replayModalTitle: 'Повтор матча',
  replayCloseAria: 'Закрыть повтор',
  replayEmpty: 'Нет данных повтора для этого матча.',
  replayStepLabel: (step, total) => `${step}/${total}`,
  replayPrev: 'Назад',
  replayNext: 'Далее',
  replayPlay: 'Старт',
  replayPause: 'Пауза',
  replayEventStart: 'Начало матча',
  replayEventRoll: (diceText) => `Бросок: ${diceText}`,
  replayEventMove: 'Ход фишкой',
  replayEventKick: 'Срубил соперника!',
  replayEventFinish: 'Фишка дома!',
  replayEventSkip: 'Пропуск хода',
  replayEventWin: 'Победа!',

  recordsModalTitle: 'Рекорды и история',
  recordsCloseAria: 'Закрыть рекорды',
  recordsTabHistory: 'История',
  recordsTabLeaderboard: 'Рейтинг',
  recordsStatGames: 'Игр',
  recordsStatWins: 'Побед',
  recordsStatWinRate: 'Винрейт',
  recordsStatKicks: 'Срубл.',
  recordsLocalStatsNote: 'Статистика и история хранятся локально на этом устройстве. В личную статистику идут только матчи с ботом; локальные партии остаются в истории.',
  recordsSaveProfile: 'Сохранить',
  recordsSavedNotice: 'Сохранено',
  recordsHistoryGuestNote: 'До 20 последних матчей на устройстве.',
  recordsHistoryEmpty: 'Матчей пока нет.',
  recordsWonBadge: 'Победа',
  recordsLostBadge: 'Поражение',
  recordsLocalBadge: 'Лок.',
  recordsModeAi: 'с ботом',
  recordsModeLocal: 'На одном устр.',
  recordsModeOnline: 'Онлайн',
  recordsLeaderboardLocalHint: 'Онлайн-рейтинг не подключён. Показана локальная статистика.',
  recordsLeaderboardEmpty: 'Сыграйте матч для первой записи.',
  recordsGuestHint: 'Локальный режим · браузер',
  recordsRefresh: 'Обновить',

  turnLabel: (turns) => `Ход ${turns}`,
  bonusRollBadge: 'Бонус',
  copiedShort: 'Скоп.',
  inviteShort: 'Звать',
  playingStatus: 'Ходит',
  matchLogButton: 'Журнал',
  matchLogTitle: 'Журнал матча',
  cameraLockTitle: 'Блок. камеру',
  cameraUnlockTitle: 'Разблок. камеру',
  resetCameraTitle: 'Сброс камеры',
  zoomInTitle: 'Ближе',
  zoomOutTitle: 'Дальше',
  closedSeat: 'Закрыто',
  roomInviteMobile: (code) => `Код · ${code}`,
  reconnectingBanner: 'Переподключение...',
  emojiReactionsLabel: 'Реакции',
  quickReactions: ['Класс!', 'Красиво!', 'Почти!', 'Ещё раз!'],
  chatReportAria: 'Пожаловаться',
  chatPlaceholder: 'Сообщение...',
  chatSendAria: 'Отправить',
  chatButton: 'Чат',
  dieFilterTitle: (value) => `Фильтр по кубику ${value}`,
  rollDiceBtn: 'Бросить',
  takeControlBtn: 'Взять управление',
  promptChooseCell: 'Нажмите клетку назначения',
  promptPickHorse: (diceText) => `Выберите фишку (${diceText})`,
  promptNoMoves: 'Нет ходов',
  promptBotThinking: (name) => `${name} думает...`,
  promptWaitingPlayer: (name) => `Ждём ${name}...`,
  replayOnlineTitle: 'Повтор онлайн-партии',
  replayOnlineUnavailable: 'Повтор недоступен (истёк срок или нет доступа).',
  accountButton: 'Аккаунт',
  accountGuest: 'Гость',
  accountSignIn: 'Привязать аккаунт',
  accountSignInGoogle: 'Войти через Google',
  accountSignInApple: 'Войти через Apple',
  accountSignedIn: 'Привязан',
  accountSignOut: 'Выйти',
  accountDelete: 'Удалить аккаунт',
  accountDeleteConfirm: 'Удалить аккаунт и личные данные в течение 30 дней?',
  accountLinked: 'Настройки, история и достижения сохранены.',
  accountGuestLinkedElsewhere: 'Вход выполнен, но данные гостя на этом устройстве уже привязаны к другому аккаунту и не были объединены.',
  accountUnconfigured: 'Вход не настроен на сервере.',
  accountErrorPopupBlocked: 'Браузер заблокировал окно входа. Разрешите всплывающие окна для этого сайта и попробуйте снова.',
  accountErrorTimeout: 'Время ожидания входа истекло. Попробуйте снова.',
  accountErrorNetwork: 'Не удалось связаться с сервером входа. Проверьте соединение и попробуйте снова.',
  accountErrorToken: 'Не удалось завершить вход. Попробуйте снова.',
  leaderboardGlobalTitle: 'Официальная таблица',
  leaderboardMinGames: (n) => `Нужно минимум ${n} зачётных партий`,
  leaderboardEmpty: 'Пока нет игроков с допуском.',
  leaderboardLoading: 'Загрузка таблицы...',
  leaderboardRank: 'Место',
  leaderboardPoints: 'Очки',
};

export const I18N: Record<Lang, I18nStrings> = { vn, en, ru };

export function normalizeLang(value: string | null | undefined): Lang {
  if (value === 'en' || value === 'ru' || value === 'vn') return value;
  return 'vn';
}

/**
 * Tên mặc định theo ngôn ngữ ("Người chơi Đỏ", "Máy Đỏ", "Bạn (Đỏ)"…).
 * Dùng để biết khi nào có thể đổi tên hiển thị khi người chơi đổi ngôn ngữ
 * hoặc đổi kiểu điều khiển (người/máy).
 */
export function isDefaultPlayerName(seat: SeatIndex, name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  return Object.values(I18N).some((dict) => {
    const seatName = dict.seatNames[seat];
    return (
      trimmed === dict.defaultPlayerYou(seatName) ||
      trimmed === dict.defaultPlayerBot(seatName) ||
      trimmed === dict.defaultPlayerHuman(seatName)
    );
  });
}

/**
 * Tạo cấu hình 4 ghế mặc định theo ngôn ngữ: bạn (ghế 3) là người, ba ghế còn lại là bot.
 * Dùng cho ván đấu với AI / chơi nhanh và làm giá trị khởi tạo của LocalSetupScreen.
 */
export function createLocalizedPlayers(
  lang: Lang,
  characters: Record<SeatIndex, CharacterId> = DEFAULT_SEAT_CHARACTERS,
  customHumanName?: string,
  botDifficulty: BotDifficulty = 'smart'
): Record<SeatIndex, PlayerConfig> {
  const t = I18N[lang];
  const humanName =
    customHumanName && customHumanName.trim()
      ? customHumanName.trim()
      : t.defaultPlayerYou(t.seatNames[3]);
  return {
    3: {
      seat: 3,
      name: humanName,
      control: 'human' as SeatControl,
      character: characters[3],
      botDifficulty,
    },
    0: {
      seat: 0,
      name: t.defaultPlayerBot(t.seatNames[0]),
      control: 'bot' as SeatControl,
      character: characters[0],
      botDifficulty,
    },
    1: {
      seat: 1,
      name: t.defaultPlayerBot(t.seatNames[1]),
      control: 'bot' as SeatControl,
      character: characters[1],
      botDifficulty,
    },
    2: {
      seat: 2,
      name: t.defaultPlayerBot(t.seatNames[2]),
      control: 'bot' as SeatControl,
      character: characters[2],
      botDifficulty,
    },
  };
}

export function formatGameLog(lang: Lang, entry: GameLogEntry): string {
  const t = I18N[lang];
  const seat = t.seatNames[entry.seat];
  switch (entry.kind) {
    case 'roll':
      return `${seat}: ${t.replayEventRoll((entry.dice ?? []).join(' & '))}`;
    case 'deploy':
      return `${seat}: ${t.moveDeploy}`;
    case 'kick':
      return `${seat}: ${t.replayEventKick}`;
    case 'finish':
      return `${seat}: ${t.replayEventFinish}`;
    case 'skip':
      return `${seat}: ${t.replayEventSkip}`;
    case 'win':
      return `${seat}: ${t.replayEventWin}`;
    default:
      return `${seat}: ${t.moveTrack(entry.steps ?? 0)}`;
  }
}
