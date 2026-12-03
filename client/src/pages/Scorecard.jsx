import { useParams } from 'react-router-dom'
import { Legend, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from 'recharts'
import { ArenaLink, PageHeading, Resource, StatusTag } from '../components/ArenaUI.jsx'
import { useResource } from '../hooks/useResource.js'

const colors = ['#fde68a', '#f59e0b', '#10b981', '#60a5fa', '#f472b6']
const dimensions = [
  ['team', 'Team'],
  ['market', 'Market'],
  ['traction', 'Traction'],
  ['unitEconomics', 'Unit Economics'],
  ['valuation', 'Valuation'],
]

export default function Scorecard() {
  const { pitchId } = useParams()
  const state = useResource('/pitches/' + pitchId + '/scorecard')

  return (
    <section className="arena-page">
      <PageHeading eyebrow="Post-pitch evaluation" title="Pitch scorecard">
        <a className="button primary" href={'/api/v1/pitches/' + pitchId + '/scorecard.pdf'} target="_blank" rel="noreferrer">
          Download PDF
        </a>
        <ArenaLink to={'/pitches/' + pitchId}>Back to lobby</ArenaLink>
      </PageHeading>
      <Resource state={state} label="Generating scorecard…">{(card) => {
        const scoredSharks = card.perShark.filter((s) => s.scores)
        const radarData = dimensions.map(([key, label]) => {
          const row = { metric: label }
          for (const shark of scoredSharks) row[shark.name] = shark.scores[key]
          return row
        })
        const money = (value) => value == null ? '—' : new Intl.NumberFormat(
          card.currency === 'INR' ? 'en-IN' : undefined,
          { style: 'currency', currency: card.currency || 'INR', maximumFractionDigits: 2 },
        ).format(value)

        return (
          <>
            <div className="arena-message">
              <div className="actions">
                <StatusTag positive={card.outcome?.type === 'DEAL'}>{card.outcome?.type ?? card.phase}</StatusTag>
                <strong>Overall score: {card.overall} / 100</strong>
              </div>
              <p>{card.summary}</p>
            </div>

            {card.dealMath && (
              <section className="arena-section">
                <h2>Deal valuation & terms</h2>
                <dl className="arena-facts">
                  <div><dt>Instrument</dt><dd>{card.dealMath.instrument}</dd></div>
                  <div><dt>Investment</dt><dd>{money(card.dealMath.amount)} for {card.dealMath.equity}%</dd></div>
                  <div><dt>Post-money valuation</dt><dd>{money(card.dealMath.postMoney)}</dd></div>
                  <div><dt>Revenue multiple</dt><dd>{card.dealMath.revenueMultiple ? `${card.dealMath.revenueMultiple}x` : '—'}</dd></div>
                  <div><dt>Founder ownership left</dt><dd>{card.dealMath.founderOwnership}%</dd></div>
                  {card.dealMath.debtRepayment != null && (
                    <div><dt>Debt repayment</dt><dd>{money(card.dealMath.debtRepayment)}</dd></div>
                  )}
                  {card.dealMath.royaltyCap != null && (
                    <div><dt>Royalty cap</dt><dd>{money(card.dealMath.royaltyCap)}</dd></div>
                  )}
                </dl>
              </section>
            )}

            {scoredSharks.length > 0 && (
              <section className="arena-section">
                <h2>Per-shark radar breakdown</h2>
                <div className="arena-message" style={{ width: '100%', height: 340 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData}>
                      <PolarGrid stroke="#ffffff2a" />
                      <PolarAngleAxis dataKey="metric" stroke="#f6f2eb" />
                      <PolarRadiusAxis angle={30} domain={[0, 10]} stroke="#bcb8c6" />
                      {scoredSharks.map((shark, index) => (
                        <Radar key={shark.sharkId} name={shark.name} dataKey={shark.name}
                          stroke={colors[index % colors.length]} fill={colors[index % colors.length]} fillOpacity={0.18} />
                      ))}
                      <Tooltip contentStyle={{ background: '#171725', border: '1px solid #ffffff22' }} />
                      <Legend />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            )}

            {card.improvements.length > 0 && (
              <section className="arena-section">
                <h2>Top improvement points</h2>
                <ul className="arena-list">
                  {card.improvements.map((point, index) => <li key={index}>{point}</li>)}
                </ul>
              </section>
            )}

            <section className="arena-section">
              <h2>Investor feedback</h2>
              <ul className="arena-list">
                {card.perShark.map((shark) => (
                  <li key={shark.sharkId} style={{ display: 'grid', justifyItems: 'start', gap: '0.4rem' }}>
                    <strong>{shark.name}</strong>
                    <p>{shark.reasoning}</p>
                    {shark.concerns.length > 0 && <p className="muted">Concerns: {shark.concerns.join(' · ')}</p>}
                  </li>
                ))}
              </ul>
            </section>

            {card.history.length > 0 && (
              <section className="arena-section">
                <h2>Offer & negotiation timeline</h2>
                <ul className="arena-list">
                  {card.history.map((item, index) => (
                    <li key={index}>
                      <span><strong>{item.speaker}</strong> · {item.text}</span>
                      <span className="muted">{new Date(item.at).toLocaleTimeString()}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )
      }}</Resource>
    </section>
  )
}
