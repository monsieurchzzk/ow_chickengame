# 치지직 참가자 LIVE 상태 확인 메모

정리일: 2026-12-01

## 목표

- 참가자 페이지에 현재 회차 참가자의 치지직 LIVE/OFFLINE 상태를 표시한다.
- 팀별 멀티뷰 링크에는 현재 LIVE 상태가 확인된 선수만 포함한다.
- 참가자 명단은 약 24명으로 예상한다.
- 페이지 방문자마다 치지직 API를 호출하지 않고, 5분마다 중앙에서 확인한 상태를 제공한다.
- 상태 확인 오류를 OFFLINE으로 오인하지 않도록 한다.

## 권장 구성

```text
GitHub Pages 참가자 페이지
  └─ 상태 JSON 요청
       └─ Cloudflare Worker가 저장된 스냅샷 반환

Cloudflare Cron Trigger (5분마다)
  └─ Worker가 치지직 Open API 조회
       └─ 참가자 상태 스냅샷을 Cloudflare KV에 저장
```

GitHub Pages는 정적 호스팅이므로 API 비밀값을 안전하게 보관하거나 서버 측 코드를 실행할 수 없다. Cloudflare Worker를 백엔드로 두고 치지직 `Client-Id`, `Client-Secret`은 Worker Secret으로 저장한다. 비밀값을 페이지의 JavaScript, HTML, 저장소에 넣지 않는다. 저장소가 비공개여도 브라우저에 전달된 비밀값은 방문자가 확인할 수 있다.

Worker의 공개 응답에는 참가자별 상태와 마지막 성공 확인 시각을 담는다. 브라우저는 새로고침 시 이 JSON을 읽는다. Worker가 치지직 API를 매번 호출하지 않도록 Cron Trigger로 미리 조회하고, 참가자 전체 상태를 JSON 한 건으로 저장한다. 공개 상태 정보이므로 Worker 응답은 공개로 둘 수 있지만, 응답 캐시와 과도한 요청 방지를 고려한다. Pages 도메인에서 Worker를 호출할 수 있도록 CORS 허용 출처를 제한한다.

## 치지직 API

- API 기본 주소: `https://openapi.chzzk.naver.com`
- 현재 라이브 목록: `GET /open/v1/lives`
- Client 인증 API는 요청 헤더에 `Client-Id`, `Client-Secret`을 사용한다.
- 라이브 목록은 시청자 수가 높은 순으로 정렬된다.
- 한 번에 조회 가능한 라이브 수는 최대 20개다.
- 다음 페이지가 있으면 응답의 `page.next`를 사용해 이어서 조회한다.
- 공식 문서에 채널 ID로 라이브 상태만 개별 조회하는 파라미터는 안내되어 있지 않다. `GET /open/v1/channels`는 채널 정보 조회용이며 라이브 상태를 확인하는 API와 다르다.

참가자 24명이라고 해서 매번 24번 호출하는 구조는 아니다. 전체 라이브 목록 페이지를 조회하고 각 결과의 `channelId`를 참가자 ID와 대조한다.

### OFFLINE 판정 주의

참가자가 첫 페이지에 없다는 것만으로 OFFLINE이라고 판정하면 안 된다. 결과가 시청자 수 순으로 정렬되어 있어 참가자 방송이 뒤 페이지에 있을 수 있다. LIVE 참가자를 모두 찾으면 조회를 일찍 끝낼 수 있지만, 발견되지 않은 참가자를 확실히 OFFLINE으로 처리하려면 목록의 마지막 페이지까지 확인해야 할 수 있다.

API 오류, 응답 형식 변경, 호출 한도 초과, 조회 중단은 OFFLINE이 아니다. 이런 경우는 `확인 불가`로 구분하고 마지막 성공 확인 시각을 함께 표시한다.

## 예상 호출량

5분 간격 확인:

- 하루 288회 확인
- 월 30일 기준 약 8,640회 확인
- 한 확인에 평균 `P`페이지가 필요하면 하루 치지직 API 호출량은 `288 × P`

| 확인당 평균 페이지 수 | API 호출/일 | API 호출/월(30일) |
|---:|---:|---:|
| 1 | 288 | 8,640 |
| 2 | 576 | 17,280 |
| 5 | 1,440 | 43,200 |

위 수치는 평균 페이지 수를 가정한 산술 추정치다. 실제 요청량은 라이브 목록 페이지 수와 API 오류 재시도에 따라 달라진다. 페이지의 새로고침 수는 치지직 API 호출량에 포함되지 않도록 해야 한다.

## 무료 플랜 및 한도

Cloudflare 공식 Workers 문서에 명시된 무료 플랜 한도:

- Worker 요청: 하루 100,000회
- Cron Trigger: 계정당 최대 5개
- Workers KV: 하루 100,000회 읽기, 1,000회 쓰기

5분마다 전체 참가자 JSON 한 건을 KV에 쓰면 하루 288회 쓰기다. 2분 간격이면 하루 720회 쓰기다. KV 무료 한도는 계정 전체 사용량을 고려해야 한다. Worker의 치지직 API 요청은 외부 API 호출이므로, Cloudflare 무료 Worker 한도와 치지직 API 한도를 각각 확인한다.

치지직 문서에는 호출 한도 초과 시 `429 TOO_MANY_REQUESTS`가 안내되어 있으나, 이 메모 작성 시 확인한 공개 문서에는 구체적인 요청 횟수 한도가 적혀 있지 않다. 실제 앱별 제한은 치지직 Developers에서 확인해야 한다. 따라서 5분 주기가 한도에 확실히 맞는다고 단정하지 말고, 처음 배포한 뒤 호출 횟수 및 `429` 응답을 모니터링한다.

## 시작 권장안

1. 현재 회차 참가자 24명의 `channelId`를 확정하고 참가자 명단을 관리한다.
2. Worker와 Cron Trigger를 구성하고 인증값은 Worker Secret으로 등록한다.
3. Cron 주기는 우선 5분으로 설정한다.
4. 응답의 `page.next`를 처리하고, 참가자 상태 전체를 JSON 하나로 KV에 저장한다.
5. 성공 상태, `확인 불가`, 마지막 확인 시각을 프런트엔드에 표시한다.
6. 실제 운영 중 한 확인에 필요한 평균 페이지 수와 `429` 발생 여부를 확인한다.
7. 호출 한도가 부족하면 주기를 늘리거나, 방송이 예상되는 시간대에만 확인하는 방식을 검토한다.

GitHub Actions로 옮겨도 치지직 API의 호출 한도가 늘어나지는 않는다. 페이지 방문자마다 API를 호출하는 구조도 피한다.

## 팀별 멀티뷰 링크

현재 회차 참가자 페이지에서 팀별 `mul.live` 링크를 제공한다. 링크 경로는 `https://mul.live/<치지직 채널 ID>/...` 형식이며, 마지막 상태 확인이 15분 이내이고 상태가 `LIVE`인 팀 선수만 포함한다. OFFLINE, 확인 불가, 갱신 지연 상태인 선수는 제외하며, 팀의 LIVE 선수가 없으면 멀티뷰 링크를 표시하지 않는다. 코치는 팀 멀티뷰 대상에서 제외한다.

## 공식 참고 문서

- [치지직 Developers](https://developers.chzzk.naver.com/)
- [치지직 Live API](https://chzzk.gitbook.io/chzzk/chzzk-api/live.md)
- [치지직 API 참고사항 및 인증 헤더](https://chzzk.gitbook.io/chzzk/chzzk-api/tips.md)
- [Cloudflare Workers 요금](https://developers.cloudflare.com/workers/platform/pricing/)
- [Cloudflare Workers 한도](https://developers.cloudflare.com/workers/platform/limits/)
