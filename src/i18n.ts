import type { CharacterId } from './game/characters.ts';
import type { SeatIndex } from './game/boardGeometry.ts';

export type Lang = 'vn' | 'en' | 'ru';

export const LANGS: { id: Lang; label: string; short: string }[] = [
  { id: 'vn', label: 'Tiếng Việt', short: 'VI' },
  { id: 'en', label: 'English', short: 'EN' },
  { id: 'ru', label: 'Русский', short: 'RU' },
];

export interface I18nStrings {
  brandTitle: string;
  brandSubtitle: string;
  bootImageAlt: string;
  bootReady: string;
  bootLoading: string;
  bootEnter: string;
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
}

const CHARACTER_NAMES: Record<Lang, Record<CharacterId, string>> = {
  vn: {
    classic: 'Ngựa Gỗ',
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
    classic: 'Toy Horse',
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
    classic: 'Деревянный конь',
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
    classic: 'Mộc mạc, bền bỉ',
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
    classic: 'Humble and steady',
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
    classic: 'Скромный и надёжный',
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
  drawTitle: 'Hết 400 lượt — ván đấu khép lại',

  leaveConfirmTitle: 'Rời ván đấu?',
  leaveConfirmBody: 'Tiến độ ván hiện tại sẽ mất.',
  cancel: 'Ở lại',
  confirm: 'Rời ván',
};

const en: I18nStrings = {
  brandTitle: 'Zodiac Ludo',
  brandSubtitle: 'The 12 zodiac race',
  bootImageAlt: 'Zodiac Ludo board floating in space',
  bootReady: 'Ready to race',
  bootLoading: 'Lighting up the cosmos…',
  bootEnter: 'Enter',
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
  drawTitle: 'Turn cap reached — match over',

  leaveConfirmTitle: 'Leave the match?',
  leaveConfirmBody: 'Current match progress will be lost.',
  cancel: 'Stay',
  confirm: 'Leave',
};

const ru: I18nStrings = {
  brandTitle: 'Zodiac Ludo',
  brandSubtitle: 'Гонка 12 знаков зодиака',
  bootImageAlt: 'Игровое поле Zodiac Ludo в космосе',
  bootReady: 'Готовы к гонке',
  bootLoading: 'Зажигаем космос…',
  bootEnter: 'Войти',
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
  drawTitle: 'Лимит ходов — матч завершён',

  leaveConfirmTitle: 'Выйти из матча?',
  leaveConfirmBody: 'Прогресс текущего матча будет потерян.',
  cancel: 'Остаться',
  confirm: 'Выйти',
};

export const I18N: Record<Lang, I18nStrings> = { vn, en, ru };

export function normalizeLang(value: string | null | undefined): Lang {
  if (value === 'en' || value === 'ru' || value === 'vn') return value;
  return 'vn';
}
