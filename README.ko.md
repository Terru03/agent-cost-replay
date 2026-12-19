# Agent Cost Replay

같은 사용량을 두 요금표로 계산해 입력, 캐시 읽기·쓰기, 출력, 추론, 도구 입력이 비용에 어떻게 반영되는지 살펴봅니다.

[데모](https://sonnypyo.github.io/agent-cost-replay/) · [설치 파일](https://github.com/sonnypyo/agent-cost-replay/releases/tag/v0.1.1) · [형식별 기준](README.md#input-formats) · [기여 방법](CONTRIBUTING.md)

## 1분 체험

1. 데모에서 Codex 예시를 엽니다. 합성 데이터 265,000토큰에 가상 단가를 적용하면 기준 비용은 0.624달러, 대안 비용은 0.4524달러입니다.
2. 대안의 **Cache read**를 0.50에서 2.00으로 바꿉니다. 출력 단가는 낮아도 대안 비용이 0.6684달러로 올라갑니다.
3. **Load local export**에서 형식을 선택하고 JSON 파일을 열거나 텍스트를 붙여 넣습니다. 파일을 읽어도 예시 요금표는 그대로이므로 실제로 비교할 단가를 입력하세요.
4. **Save rates**로 요금표를 저장하고 **Load rates**로 다시 사용합니다. **Export report**는 집계 결과를 저장합니다.

가격은 실제 서비스 요금이 아닙니다. 두 요금표는 동일한 사용량에 적용됩니다. 구독료, 할인, 세금, 모델별 토큰 수 차이와 구간별 과금 등은 포함하지 않습니다.

## 설치와 실행

Node.js 22 이상과 npm을 준비하고 빈 폴더에서 실행합니다. 별도 계정이나 API 키가 필요하지 않습니다.

```sh
base=https://github.com/sonnypyo/agent-cost-replay/releases/download/v0.1.1
curl -fsSLO "$base/agent-cost-replay-0.1.1.tgz"
curl -fsSLO "$base/SHA256SUMS"
shasum -a 256 -c SHA256SUMS
npm install --ignore-scripts ./agent-cost-replay-0.1.1.tgz
replay=./node_modules/.bin/agent-cost-replay
samples=node_modules/agent-cost-replay/examples
"$replay" demo
"$replay" compare --source codex --rates "$samples/rates.json" "$samples/codex.jsonl" --max-usd 0.50 --format json
```

개발 브랜치에서 `node cli.js demo --format markdown`을 실행하면 **Change (USD)** 열에 항목별 대안 비용에서 기준 비용을 뺀 값이 표시됩니다. Codex 예시에서는 캐시 읽기 비용이 0.036달러 늘고 일반 입력 비용이 0.0476달러 줄어듭니다. 사용한 항목의 단가가 빠지면 `unpriced`, 사용량이 0이면 `0.00`으로 표시합니다.

## 입력 파일

한 파일에는 한 형식만 넣습니다. UTF-8 JSON 객체, 배열 또는 JSONL을 사용할 수 있습니다. 최대 8 MiB, 50,000건입니다.

- [Codex](examples/codex.jsonl)는 `turn.completed`에서 캐시를 입력과 분리하고 추론을 출력과 분리합니다.
- [Claude Code](examples/claude.jsonl)는 `result`의 `usage`만 사용합니다. 캐시와 일반 입력을 더하며 개별 메시지를 재합산하지 않습니다.
- [Gemini CLI](examples/gemini.jsonl)는 `--output-format json`의 모델별 `tokens`가 필요합니다. 같은 세션의 누적 통계가 여러 번 들어오면 중단합니다.
- [Grok](examples/grok.jsonl)은 헤드리스 실행 결과의 `usage`를 사용합니다. 캐시를 별도로 더하고 추론은 출력에서 분리합니다.

Claude의 `uuid`, Grok의 `requestId` 또는 수동으로 부여한 `replay_id`가 같고 토큰 수도 같으면 한 번만 계산합니다. 같은 ID에서 수량이 달라지면 오류입니다. 식별자가 없는 기록은 각각 독립적으로 계산하므로 중복된 파일을 결합하지 마세요. 선택 항목이 빠지면 해당 수량을 0으로 처리합니다.

개발 브랜치에서는 Gemini 기록의 `replay_id`가 같을 때 `session_id`의 유무와 값도 비교합니다. 서로 다른 세션에 같은 ID를 쓰면 비용 합산을 중단합니다. 독립적인 기록에는 별도 ID를 부여하세요.

## 단가와 한도

[요금표 예시](examples/rates.json)의 `baseline`과 `alternative`에 100만 토큰당 달러 단가를 소수점 아래 6자리 이내의 문자열로 입력합니다. `"0"`은 무료입니다. 사용한 항목의 단가가 비었으면 해당 요금표의 합계와 두 금액의 차이, 한도 판정을 보류합니다. 여러 모델이 있으면 동일한 요금표를 적용합니다.

종료 코드는 정상 0, 대안 비용의 한도 초과 1, 입력 오류 또는 단가 누락 2입니다. 비용이 한도와 같으면 통과합니다.

CLI는 지정한 파일만 읽습니다. 브라우저는 원문을 업로드하지 않습니다. 보고서에는 대화 내용, 식별자, 파일명, 모델명이 들어가지 않습니다. 다만 토큰 수와 비용을 통해 단가를 추정할 수 있으니 공유 전에 확인하세요. 실제 비공개 기록은 신뢰하는 로컬 환경에서 처리하세요.

네 형식은 합성 데이터로 검증했습니다. Gemini는 실제 CLI Core 0.73.0의 통계 및 JSON 모듈로도 검증했습니다. 모델 호출과 공식 제휴는 없습니다. MIT 라이선스입니다.
