export function initialPanel(sharks, saved = []) {
  if (saved.length === 5) return saved.map(({ shark, initialBudget }) => ({ shark, initialBudget }))
  return Array.from({ length: 5 }, (_, index) => ({
    shark: sharks[index]?._id || '', initialBudget: sharks[index]?.defaultBudget ?? 100000,
  }))
}

export function SharkPanelForm({ sharks, panel, onChange, disabled }) {
  function setEntry(index, change) {
    onChange(panel.map((entry, position) => position === index ? { ...entry, ...change } : entry))
  }

  return (
    <fieldset className="arena-panel-form" disabled={disabled}>
      <legend>Investor panel</legend>
      <p className="muted">Choose five different sharks and enter their simulated starting budgets.</p>
      {panel.map((entry, index) => (
        <div className="arena-panel-row" key={index}>
          <label>Shark {index + 1}
            <select required value={entry.shark} onChange={(event) => setEntry(index, { shark: event.target.value })}>
              <option value="">Select a shark</option>
              {sharks.map((shark) => (
                <option key={shark._id} value={shark._id}
                  disabled={panel.some((other, position) => position !== index && other.shark === shark._id)}>
                  {shark.name}
                </option>
              ))}
            </select>
          </label>
          <label>Shark {index + 1} budget
            <input type="number" min="0" max={1e12} step="any" required value={entry.initialBudget}
              onChange={(event) => setEntry(index, { initialBudget: event.target.value })} />
          </label>
        </div>
      ))}
    </fieldset>
  )
}

export function panelPayload(panel) {
  return panel.map(({ shark, initialBudget }) => ({ shark, initialBudget: Number(initialBudget) }))
}

