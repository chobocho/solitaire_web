/**
 * help.ts - 도움말의 글 (DOM 을 모르는 자료). 처음 하는 지희가 묻고, 아는 보희가 답한다.
 *
 * 한 쪽은 다섯 마디까지, 한마디는 네 문장까지, 한 문장은 44자까지다. 예시의 ○/✕ 는
 * tests/help.test.mjs 가 진짜 규칙 함수로 확인하므로, 규칙과 다르게 적으면 시험이 실패한다.
 */
export type Face = `jihee_${'ask' | 'pad' | 'wow' | 'good'}` | `bohee_${'tip' | 'book' | 'happy' | 'think'}`;
export const isJihee = (f: Face): boolean => f.startsWith('jihee');

/** 카드 이름은 무늬(s h d c)와 숫자(a 2…10 j q k). on 이 null 이면 빈 자리. */
export interface Example { place: 'tableau' | 'foundation'; on: string | null; put: string; ok: boolean; why: string }
export type Block =
  | { kind: 'say'; face: Face; text: string }
  | { kind: 'examples'; items: Example[] }
  | { kind: 'table'; rows: Array<[string, string]>; wide?: boolean };
export interface HelpPage { title: string; blocks: Block[] }

const say = (face: Face, text: string): Block => ({ kind: 'say', face, text });
const table = (...rows: Array<[string, string]>): Block => ({ kind: 'table', rows });
const examples = (...items: Example[]): Block => ({ kind: 'examples', items });

export const PRIVACY_TITLE = '개인정보처리방침', PRIVACY_URL = 'chobocho.tistory.com/2461551';

export const HELP: HelpPage[] = [
  { title: '무엇을 하는 놀이일까', blocks: [
    say('jihee_ask', '카드가 잔뜩 깔려 있네. 어떻게 하면 이기는 거야?'),
    say('bohee_tip', '오른쪽 위의 네 칸에 카드 52장을 모두 올리면 이겨. 한 칸에는 같은 무늬만 올려. A부터 K까지 차례대로 쌓으면 돼.'),
    examples(
      { place: 'foundation', on: null, put: 'ha', ok: true, why: '빈 칸은 A부터' },
      { place: 'foundation', on: 'ha', put: 'h2', ok: true, why: 'A 다음은 2' },
      { place: 'foundation', on: 'ha', put: 'd2', ok: false, why: '무늬가 다름' },
    ),
    say('jihee_good', '아래쪽 카드를 옮기면서 A부터 찾으면 되겠다!'),
  ] },
  { title: '아래 일곱 줄에 놓기', blocks: [
    say('jihee_ask', '아래쪽 줄에는 아무 카드나 놓아도 돼?'),
    say('bohee_book', '색이 다르고 숫자가 하나 작은 카드만 놓을 수 있어. 빨강과 검정이 번갈아 나오면 맞아.'),
    examples(
      { place: 'tableau', on: 's8', put: 'h7', ok: true, why: '검정 8에 빨강 7' },
      { place: 'tableau', on: 's8', put: 'c7', ok: false, why: '색이 같음' },
      { place: 'tableau', on: 's8', put: 'h6', ok: false, why: '7을 건너뜀' },
    ),
    say('bohee_tip', '차례대로 이어진 카드는 여러 장을 한꺼번에 옮길 수 있어. 옮기고 싶은 맨 위 카드를 잡고 끌면 돼.'),
  ] },
  { title: '뒤집힌 카드와 빈 줄', blocks: [
    say('jihee_ask', '뒤집힌 카드는 언제 볼 수 있어?'),
    say('bohee_tip', '그 위에 놓인 카드를 모두 옮기면 저절로 뒤집혀. 뒤집힌 카드가 많은 줄부터 치우면 길이 잘 열려.'),
    examples(
      { place: 'tableau', on: null, put: 'sk', ok: true, why: '빈 줄에는 K' },
      { place: 'tableau', on: null, put: 'hq', ok: false, why: 'K가 아님' },
    ),
    say('bohee_think', '한 줄을 다 비우면 그 자리에는 K만 놓을 수 있어. 옮길 K가 있는지 먼저 살펴봐.'),
  ] },
  { title: '카드 더미에서 뽑기', blocks: [
    say('jihee_wow', '더 옮길 카드가 하나도 없어!'),
    say('bohee_tip', '왼쪽 위의 카드 더미를 눌러 봐. 카드가 뒤집혀서 옆에 놓여. 옆에 놓인 맨 위 카드는 바로 쓸 수 있어.'),
    say('jihee_ask', '더미를 다 넘기면 끝이야?'),
    say('bohee_happy', '아니야. 빈자리를 한 번 더 누르면 처음부터 다시 넘길 수 있어. 몇 번이든 괜찮아.'),
    table(['더미에 적힌 숫자', '아직 뒤집지 않은 카드의 수'], ['세 장 뽑기', '설정에서 고름. 세 장씩 뒤집고 맨 위 카드부터 쓸 수 있어 더 어려움. 다음 새 게임부터 바뀜']),
  ] },
  { title: '손과 마우스로 옮기기', blocks: [
    say('jihee_ask', '카드는 어떻게 옮겨?'),
    say('bohee_tip', '카드를 잡고 끌어서 놓으면 돼. 놓을 수 있는 자리에 오면 테두리가 빛나.'),
    table(
      ['끌어서 놓기', '카드 옮기기. 맞지 않는 자리면 제자리로 돌아감'],
      ['두 번 누르기', '그 줄의 맨 위 카드를 오른쪽 위 칸으로 올림'],
      ['더미 누르기', '카드 뒤집기. 설정에 따라 한 장이나 세 장'],
      ['위 칸에서 끌기', '올린 카드를 아래로 다시 내릴 수도 있음'],
    ),
  ] },
  { title: '단추', blocks: [
    say('jihee_ask', '잘못 옮겼어. 되돌릴 수 있어?'),
    say('bohee_happy', '되돌리기를 누르면 한 수씩 돌아가. 처음까지 돌아갈 수도 있어.'),
    table(
      ['되돌리기', '방금 둔 수를 무름'],
      ['자동완성', '위 칸에 올릴 수 있는 카드를 모두 올림'],
      ['다시 하기', '같은 카드 배열로 처음부터'],
      ['새 게임', '난이도를 고르고 새 판을 시작'],
      ['톱니바퀴', '소리, 배경, 카드 모양, 이펙트, 통계, 포기'],
      ['끝의 연출', '판을 누르거나 아무 글쇠나 누르면 건너뜀'],
      ['나가기', '게임을 종료할지 물어봄. 하던 판은 저장됨'],
      ['뒤로 가기', '열린 창을 하나씩 닫고, 없으면 나갈지 물어봄'],
    ),
  ] },
  { title: '글쇠로 하기', blocks: [
    say('jihee_pad', '마우스 없이 글쇠로도 할 수 있어?'),
    say('bohee_tip', '옮길 자리의 글쇠를 누르고, 놓을 자리의 글쇠를 눌러. Ctrl을 누르고 있으면 어느 글쇠인지 판에 보여.'),
    table(
      ['1 ~ 7', '아래 일곱 줄'], ['Q W E R', '오른쪽 위 네 칸'], ['S', '더미 뒤집기'], ['D', '뒤집어 놓은 카드'],
      ['Enter', '고른 카드를 위 칸으로 올림'], ['Z', '되돌리기'], ['N', '새 게임'],
      ['Space', '일시정지'], ['Esc', '고른 것 취소, 창 닫기'], ['F1', '도움말'],
    ),
  ] },
  { title: '난이도와 꾸미기', blocks: [
    say('jihee_wow', '너무 어려워. 쉬운 판은 없어?'),
    say('bohee_tip', '새 게임을 누를 때 난이도를 골라 봐. 하, 중, 상은 모두 풀 수 있는 판만 나와.'),
    say('bohee_think', '랜덤은 아무렇게나 섞은 판이야. 풀 수 없는 판이 나올 수도 있어.'),
    say('jihee_good', '설정에서 배경과 카드 모양도 바꿔 봐야지!'),
    table(['시작 로고', '게임을 켤 때 나오는 로고를 켜고 끔. 로고는 아무 데나 눌러 넘길 수 있음'], ['화면 꾸미기', '배경 2가지, 앞면 3가지, 뒷면 6가지'], ['큰 숫자 앞면', '전화기처럼 작은 화면에서 읽기 좋음'], ['통계', '설정과 시작 화면에서 봄. 포기하거나 두던 판을 버리면 진 판으로 셈. 한 장과 세 장 뽑기를 따로 셈']),
  ] },
  { title: '저장과 만든 것', blocks: [
    say('jihee_ask', '하다가 창을 닫으면 처음부터 다시 해야 해?'),
    say('bohee_happy', '아니야. 한 수마다 저절로 저장돼. 다시 열고 이어하기를 누르면 그대로 이어져.'),
    table(
      ['저장하는 곳', '지금 쓰는 기기의 브라우저에만 저장합니다. 어디로도 보내지 않습니다.'],
      ['그림', '카드, 캐릭터, 단추, 이펙트 그림은 AI로 만들었습니다. 클래식 카드는 처음부터 쓰던 그림입니다.'],
      ['소리', '효과음과 음악은 코드로 만든 소리입니다.'],
      ['글꼴', 'Noto Sans KR (SIL Open Font License 1.1)'],
    ),
  ] },
  // 블로그의 방침과 같은 내용이어야 한다. 구글 플레이는 앱 안에서도 방침을 볼 수 있게 하라고 한다.
  { title: PRIVACY_TITLE, blocks: [
    say('jihee_ask', '내 정보는 어디로 가?'),
    say('bohee_book', '아무 데도 가지 않아. 게임의 기록은 이 기기에만 남아.'),
    table(
      ['시행일', '2027년 1월 2일부터 적용합니다.'],
      ['수집', '개인정보를 수집하지 않습니다. 가입, 광고, 결제, 이용 분석이 없습니다.'],
      ['전송', '게임은 어떤 정보도 밖으로 보내지 않습니다. 안드로이드 앱에는 인터넷 접속 권한이 없습니다.'],
      ['기기에 저장', '두던 판, 통계, 설정을 이 기기에만 저장합니다.'],
      ['백업', '안드로이드의 백업을 켜 두었다면 내 Google 계정에 백업될 수 있습니다. 개발자는 볼 수 없습니다.'],
      ['권한', '진동만 씁니다. 설정에서 끌 수 있습니다.'],
      ['Google Play', 'Google이 자체 방침에 따라 설치와 오류 정보를 처리하고, 그 통계를 개발자에게 보여 줄 수 있습니다.'],
      ['삭제', '앱이나 사이트의 데이터를 지우거나 앱을 삭제하면 지워집니다. 통계는 통계 화면에서도 지울 수 있습니다.'],
      ['전문과 문의', PRIVACY_URL],
    ),
  ] },
];
