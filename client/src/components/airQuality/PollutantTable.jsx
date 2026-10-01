import React, { useState } from "react";
import { formatTimestamp } from "../../utils/formatters";
import { getPollutantExplanation } from "../../utils/whoStandards";

export default function PollutantTable({
  data,
  visiblePollutants,
  tableTimelineHeader,
  getTableRowForPollutant
}) {
  const [hoveredPollutant, setHoveredPollutant] = useState(null);

  return (
    <div className="table-section">
      <table>
        <thead>
          <tr>
            <th>Pollutant</th>
            <th>Value</th>
            <th>Unit</th>
            <th>{tableTimelineHeader}</th>
            <th>WHO Status</th>
          </tr>
        </thead>
        <tbody>
          {data ? (
            visiblePollutants.map(pollutant => {
              const tableRow = getTableRowForPollutant(pollutant);
              return (
                <tr
                  key={pollutant}
                  className={hoveredPollutant?.pollutant === pollutant ? "pollutant-row active" : "pollutant-row"}
                >
                  <td
                    className="pollutant-cell"
                    onMouseEnter={event => setHoveredPollutant({ pollutant, x: event.clientX, y: event.clientY })}
                    onMouseMove={event => setHoveredPollutant({ pollutant, x: event.clientX, y: event.clientY })}
                    onMouseLeave={() => setHoveredPollutant(null)}
                  >
                    <span className="pollutant-name">{pollutant}</span>
                    <span className="pollutant-hover-hint">Hover for details</span>
                  </td>
                  <td>{tableRow.value}</td>
                  <td>{tableRow.unit}</td>
                  <td>{formatTimestamp(tableRow.timeline)}</td>
                  <td style={{ color: tableRow.status?.color || "#64748b", fontWeight: "600" }}>
                    {tableRow.status ? (
                      <>
                        <span style={{ marginRight: "4px" }}>{tableRow.status.emoji}</span>
                        {tableRow.status.status}
                      </>
                    ) : (
                      "N/A"
                    )}
                  </td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td colSpan="5" className="chart-empty-state">
                No historical measurements available for the selected filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {hoveredPollutant && (
        <div
          className="pollutant-hover-tooltip"
          style={{ left: hoveredPollutant.x + 16, top: hoveredPollutant.y + 16 }}
        >
          <div className="pollutant-hover-tooltip-title">{hoveredPollutant.pollutant}</div>
          <div className="pollutant-hover-tooltip-text">{getPollutantExplanation(hoveredPollutant.pollutant)}</div>
        </div>
      )}
    </div>
  );
}
