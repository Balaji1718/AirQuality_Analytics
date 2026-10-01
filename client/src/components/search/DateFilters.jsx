import React from "react";

export default function DateFilters({
  fromYear, setFromYear,
  toYear, setToYear,
  fromMonth, setFromMonth,
  toMonth, setToMonth,
  fromDay, setFromDay,
  toDay, setToDay,
  fromHour, setFromHour,
  toHour, setToHour
}) {
  return (
    <div className="filters-section">
      <div className="filter-item">
        <label>From Year</label>
        <select value={fromYear} onChange={e => setFromYear(e.target.value)}>
          <option value="">--</option>
          <option>2021</option>
          <option>2022</option>
          <option>2023</option>
          <option>2024</option>
          <option>2025</option>
        </select>
      </div>
      <div className="filter-item">
        <label>To Year</label>
        <select value={toYear} onChange={e => setToYear(e.target.value)}>
          <option value="">--</option>
          <option>2021</option>
          <option>2022</option>
          <option>2023</option>
          <option>2024</option>
          <option>2025</option>
        </select>
      </div>
      <div className="filter-item">
        <label>From Month</label>
        <select value={fromMonth} onChange={e => setFromMonth(e.target.value)}>
          <option value="">--</option>
          <option value="1">Jan</option>
          <option value="2">Feb</option>
          <option value="3">Mar</option>
          <option value="4">Apr</option>
          <option value="5">May</option>
          <option value="6">Jun</option>
          <option value="7">Jul</option>
          <option value="8">Aug</option>
          <option value="9">Sep</option>
          <option value="10">Oct</option>
          <option value="11">Nov</option>
          <option value="12">Dec</option>
        </select>
      </div>
      <div className="filter-item">
        <label>To Month</label>
        <select value={toMonth} onChange={e => setToMonth(e.target.value)}>
          <option value="">--</option>
          <option value="1">Jan</option>
          <option value="2">Feb</option>
          <option value="3">Mar</option>
          <option value="4">Apr</option>
          <option value="5">May</option>
          <option value="6">Jun</option>
          <option value="7">Jul</option>
          <option value="8">Aug</option>
          <option value="9">Sep</option>
          <option value="10">Oct</option>
          <option value="11">Nov</option>
          <option value="12">Dec</option>
        </select>
      </div>
      <div className="filter-item">
        <label>From Day</label>
        <select value={fromDay} onChange={e => setFromDay(e.target.value)}>
          <option value="">--</option>
          {Array.from({ length: 31 }, (_, i) => <option key={i+1} value={i+1}>{i+1}</option>)}
        </select>
      </div>
      <div className="filter-item">
        <label>To Day</label>
        <select value={toDay} onChange={e => setToDay(e.target.value)}>
          <option value="">--</option>
          {Array.from({ length: 31 }, (_, i) => <option key={i+1} value={i+1}>{i+1}</option>)}
        </select>
      </div>
      <div className="filter-item">
        <label>From Hour</label>
        <select value={fromHour} onChange={e => setFromHour(e.target.value)}>
          <option value="">--</option>
          {Array.from({ length: 24 }, (_, i) => {
            const h = i.toString().padStart(2, "0") + ":00";
            return <option key={i} value={h}>{h}</option>;
          })}
        </select>
      </div>
      <div className="filter-item">
        <label>To Hour</label>
        <select value={toHour} onChange={e => setToHour(e.target.value)}>
          <option value="">--</option>
          {Array.from({ length: 24 }, (_, i) => {
            const h = i.toString().padStart(2, "0") + ":00";
            return <option key={i} value={h}>{h}</option>;
          })}
        </select>
      </div>
    </div>
  );
}
