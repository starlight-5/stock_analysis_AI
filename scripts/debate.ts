/**
 * 4단계 로컬 실행: 한 종목의 토론을 끝까지 돌리고 환각률을 잰다.
 *
 *   python ml/scripts/export_brief_input.py --ticker AAPL      # 입력 만들기 (ml/data/briefs/)
 *   npx tsx scripts/debate.ts ml/data/briefs/input_AAPL_2026-12-18.json [--dry]
 *
 * --dry: Gemini 를 부르지 않고 공통 자료만 출력한다. 결과는 입력 옆 debate_*.json 에 저장한다 (Tiingo 데이터라 커밋 안 함).
 * GEMINI_API_KEY, LLM_MODEL_ANALYST, LLM_MODEL_MODERATOR 는 .env.local 에서 읽는다.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { config } from 'dotenv'
import { briefText } from '@/lib/agents/factBrief'
import { prepareBrief, type BriefInput } from '@/lib/agents/prepare'
import { PERSONAS, runDebate } from '@/lib/agents/debate'
import { modelForRole } from '@/lib/llm'

config({ path: '.env.local', override: false })

async function main() {
  const file = process.argv[2]
  if (!file) throw new Error('입력 JSON 경로를 주세요')
  const input = JSON.parse(readFileSync(file, 'utf-8')) as BriefInput
  const brief = await prepareBrief(input)
  console.log(briefText(brief))
  if (process.argv.includes('--dry')) return

  console.log(`\n분석가 모델 ${modelForRole('analyst')}, 사회자 모델 ${modelForRole('moderator')} — 토론 시작`)
  const d = await runDebate(brief)
  const out = path.join(path.dirname(file), `debate_${d.ticker}_${d.asOf}.json`)
  writeFileSync(out, JSON.stringify({ brief, debate: d }, null, 2), 'utf-8')

  console.log(`\n=== ${d.ticker} ${d.asOf}  점수 ${d.score > 0 ? '+' : ''}${d.score} (−20~+20) ===`)
  for (const a of d.analysts) {
    const p = PERSONAS.find((x) => x.id === a.persona)!
    console.log(`- ${p.name}: 1라운드 ${a.round1.stance}(${a.round1.confidence}) → 2라운드 ${a.round2.stance}(${a.round2.confidence}), 반박 대상 ${a.round2.target}`)
  }
  console.log(`사회자 요약: ${d.moderator.summary}`)
  const h = d.hallucination
  console.log(`\n환각률 ${(h.rate * 100).toFixed(1)}% (숫자 ${h.total}개 중 ${h.unsupported}개가 자료에 없음)`)
  for (const [k, v] of Object.entries(h.byAgent)) console.log(`  ${k}: ${v.unsupported}/${v.total}`)
  if (h.examples.length) console.log('  자료에 없는 숫자:', h.examples.map((e) => `${e.raw}@${e.where}`).join(', '))
  console.log(`잘못된 인용 ${d.invalidCitations.length}건, LLM 호출 ${d.calls}회, ${(d.elapsedMs / 1000).toFixed(1)}초`)
  console.log(`저장: ${out}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
