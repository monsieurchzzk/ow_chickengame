export const participantRounds = [
  { round: 3, title: "제3회 치킨게임", current: true },
  { round: 2, title: "제2회 치킨게임", current: false },
  { round: 1, title: "제1회 치킨게임", current: false }
];

export const currentParticipantRound = participantRounds.find((round) => round.current)?.round || 3;
export const participantLiveStatusSheetGid = "723424786";
export const participantLiveStatusRefreshMs = 5 * 60 * 1000;
export const participantLiveStatusMaxAgeMs = 15 * 60 * 1000;

export const currentRoundPositions = [
  "감독",
  // "탱커",
  // "딜러A",
  // "딜러B",
  // "힐러A",
  // "힐러B",
];

export const currentRoundParticipants = [
  {
    name: "투유",
    position: "감독",
    channelName: "투유toyou 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/ccb95b80ee7be27f845e4f86fd9e159f"
  },
  {
    name: "비글명수",
    position: "감독",
    channelName: "",
    channelUrl: ""
  },
  {
    name: "콩빈e",
    position: "감독",
    channelName: "콩빈e 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/b8b3e8c37bafc3a7019f1555ecff7a9c"
  },
  {
    name: "세티아",
    position: "감독",
    channelName: "세티아 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/66df6e4f80e556706da391ed59aefbf9"
  }
];

export const currentRoundCoaches = [
  {
    name: "대진유",
    position: "탱커 코치",
    channelName: "대진유 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/5e5672f83c5250952fc750e068ef3c04"
  },
  {
    name: "신소칩",
    position: "딜러 코치",
    channelName: "신소칩 채널 - CHZZK",
    channelUrl: "https://chzzk.naver.com/acbdf61e7c0b45219e9d2a97e451ce77"
  },
  {
    name: "카라스샘",
    position: "지원 코치",
    channelName: "카라스샘 채널 - CHZZK",
    channelUrl: ""
  }
];
