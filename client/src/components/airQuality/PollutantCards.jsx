import React from "react";
import { ResponsiveContainer, LineChart, CartesianGrid, XAxis, YAxis, Tooltip, Line } from "recharts";
import { formatTick } from "../../utils/formatters";
import { pollutantChartColors } from "../../utils/whoStandards";

function PollutantCards({ chartCards, isLoading, data, city }) {
  if (isLoading) {
    return (
      <div className="chart-loading">
        <div className="skeleton-loader">
          <div className="skeleton-bar"></div>
          <div className="skeleton-bar"></div>
          <div className="skeleton-bar"></div>
          <div className="skeleton-bar"></div>
          <div className="skeleton-bar"></div>
          <div className="skeleton-bar"></div>
        </div>
        <p className="loading-text">Fetching pollutant levels for {city}... Please wait.</p>
      </div>
    );
  }

  if (!data) {
    return <p style={{ color: "gray" }}>No data yet. Enter a city or country and click Show Data.</p>;
  }

  return (
    <div className="pollutant-card-scroll fade-in">
      <div className="pollutant-card-row">
        {chartCards.length > 0 ? (
          chartCards.map(({ pollutant, seriesData }) => (
            <div className="pollutant-chart-card" key={pollutant}>
              <div className="pollutant-chart-title">{pollutant}</div>
              <div style={{ width: "100%", height: 220 }}>
                <ResponsiveContainer>
                  <LineChart data={seriesData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis
                      dataKey="time"
                      tick={{ fontSize: 11 }}
                      interval="preserveStartEnd"
                      label={{ value: "Timeline", position: "insideBottom", offset: -5, style: { fontSize: 11, fill: "#64748b" } }}
                      tickFormatter={formatTick}
                    />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      label={{ value: "Value", angle: -90, position: "insideLeft", style: { fontSize: 11, fill: "#64748b" } }}
                    />
                    <Tooltip labelFormatter={formatTick} />
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke={pollutantChartColors[pollutant] || "#4f8df6"}
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          ))
        ) : (
          <div className="chart-empty-state chart-empty-wide">
            No chart data available for the selected pollutants.
          </div>
        )}
      </div>
    </div>
  );
}

export default React.memo(PollutantCards);
