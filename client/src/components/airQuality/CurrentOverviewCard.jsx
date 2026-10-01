import React from "react";

export default function CurrentOverviewCard({ data }) {
  if (!data) return null;

  const resolvedLoc = data.resolvedLocation || data.measurements?.[0]?.location || data.city || "Unknown Location";
  const coords = data.resolvedCoordinates || data.measurements?.[0]?.coordinates;
  const lat = coords ? (Array.isArray(coords) ? coords[0] : (coords.latitude ?? coords.lat)) : null;
  const lon = coords ? (Array.isArray(coords) ? coords[1] : (coords.longitude ?? coords.lon)) : null;
  const mapUrl = (lat != null && lon != null) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lat + ',' + lon)}` : null;

  return (
    <div style={{ marginTop: "16px", padding: "12px", backgroundColor: "#f0f8ff", borderRadius: "5px" }}>
      <strong>Location:</strong> {resolvedLoc}
      {data.providerLocation && data.providerLocation !== data.resolvedLocation && (
        <div style={{ fontSize: "12px", color: "#444", marginTop: "6px" }}>
          Provider location: {data.providerLocation}
        </div>
      )}
      {mapUrl && (
        <div style={{ fontSize: "12px", color: "#444", marginTop: "6px" }}>
          Coordinates: {lat}, {lon} • <a href={mapUrl} target="_blank" rel="noreferrer">View on Google Maps</a>
        </div>
      )}
      {data.empty && data.emptyMessage && (
        <div style={{ fontSize: "12px", color: "#8a5d00", marginTop: "6px" }}>
          {data.emptyMessage}
        </div>
      )}
      {data.searchContext?.level && (
        <div style={{ fontSize: "12px", color: "#666", marginTop: "4px" }}>
          Search level: {data.searchContext.level}
          {data.searchContext.country ? ` • Country: ${data.searchContext.country}` : ""}
        </div>
      )}
      <div style={{ fontSize: "12px", color: "#666", marginTop: "6px" }}>
        Historical data from {data.from || "-"} to {data.to || "-"}
      </div>
    </div>
  );
}
