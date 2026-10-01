import React from 'react';

export default function StatusBanners({ statusBanners }) {
  if (!statusBanners) return null;

  return (
    <>
      {statusBanners.historical && (
        <div style={{
          backgroundColor: '#f0f8ff',
          border: '1px solid #ddd',
          borderRadius: '5px',
          padding: '10px 15px',
          margin: '10px 0',
          fontSize: '14px'
        }}>
          <span style={{ marginRight: '8px' }}>📊</span>
          <strong>Historical Data:</strong>
          <span style={{ marginLeft: '8px' }}>
            {statusBanners.historical.totalRecords} records
            {statusBanners.historical.earliestDate && statusBanners.historical.latestDate && (
              <span>
                {statusBanners.historical.isCommonRange ? (
                  <span> • Common range: {statusBanners.historical.earliestDate} to {statusBanners.historical.latestDate} ({statusBanners.historical.commonDays} days with all 6 cities)</span>
                ) : (
                  <span> from {statusBanners.historical.earliestDate} to {statusBanners.historical.latestDate}</span>
                )}
              </span>
            )}
            {statusBanners.historical.citiesCount > 0 && (
              <span> • {statusBanners.historical.citiesCount} cities monitored</span>
            )}
            <span> • Use date filters for historical searches</span>
          </span>
        </div>
      )}

      {statusBanners.liveMonitoring && (
        <div style={{
          backgroundColor: '#f0f8ff',
          border: '1px solid #ddd',
          borderRadius: '5px',
          padding: '10px 15px',
          margin: '10px 0',
          fontSize: '14px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <span style={{ marginRight: '8px' }}>🔴</span>
            <strong>Live Monitoring:</strong>
          </div>
          
          <div style={{ 
            flex: 1, 
            overflow: 'hidden', 
            whiteSpace: 'nowrap',
            position: 'relative',
            height: '20px'
          }}>
            <span className="scrolling-cities">
              Delhi, India • Mumbai, India • Bengaluru, India • Chennai, India • Kolkata, India • Hyderabad, India • Delhi, India • Mumbai, India • Bengaluru, India • Chennai, India
            </span>
          </div>
          
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <span style={{
              backgroundColor: '#28a745',
              color: 'white',
              padding: '2px 6px',
              borderRadius: '3px',
              fontSize: '11px',
              fontWeight: 'bold'
            }}>
              LIVE
            </span>
            <span style={{ fontSize: '12px', color: '#666' }}>
              6 cities • Always active
            </span>
          </div>
        </div>
      )}
    </>
  );
}
