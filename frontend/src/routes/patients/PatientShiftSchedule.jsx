import { useEffect, useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';
import Table from 'react-bootstrap/Table';
import { useNavigate, useParams } from 'react-router-dom';
import SidePanel from "../../components/SidePanel";
import { useUser } from '../../context/UserContext';
import "../../css/mar_shift_schedule_styles.css";
import axios, { discontinueMedicationOrder, getMar } from "../../utils/api";
import { allergyText } from "../../utils/marFormat";

// shift schedule page for one patient
const ShiftSchedule = () => {
  // patient id from the url
  const { id } = useParams();
  const navigate = useNavigate();
  const [MARData, setMARData] = useState();
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const { user } = useUser();
  const [patient, setPatient] = useState(null);
  const [openSlot, setOpenSlot] = useState(null);
  const [activeView, setActiveView] = useState("Scheduled");

  // current time, updated every minute so "due now" and "overdue" stay right
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  // order ids whose notes are opened up to full length
  const [openNotes, setOpenNotes] = useState(() => new Set());
  const toggleNote = (orderId) =>
    setOpenNotes((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });

  // discontinue dialog: the order being stopped (null when closed)
  const [discontinueOrder, setDiscontinueOrder] = useState(null);
  const [discontinueReason, setDiscontinueReason] = useState("");
  const [discontinueErrors, setDiscontinueErrors] = useState([]);
  const [discontinuing, setDiscontinuing] = useState(false);

  // instructors and admins can add and discontinue orders
  const canDiscontinue = (user?.roles ?? []).some((r) => ["Admin", "Instructor"].includes(r));

  // orders that have not been discontinued
  const activeOrders = MARData?.orders.filter((o) => !o.discontinuedAt) ?? [];
  const scheduledOrders = activeOrders.filter((o) => o.orderType === "Scheduled");
  const prnOrders = activeOrders.filter((o) => o.orderType === "PRN");
  const discontinuedOrders = MARData?.orders.filter((o) => o.discontinuedAt) ?? [];

  // time columns for the tab being shown (PRN has none)
  const timesOf = (orders) => [...new Set(orders.flatMap((o) => o.dueTimes ?? []))].sort();
  const viewTimes =
    activeView === "Scheduled" ? timesOf(scheduledOrders)
      : activeView === "Discontinued" ? timesOf(discontinuedOrders.filter((o) => o.orderType === "Scheduled"))
        : [];

  // viewing today? then the column within 60 minutes of now is highlighted, like OPOR
  const isToday = selectedDate.toDateString() === new Date(now).toDateString();
  const isCurrentTime = (time) => {
    if (!isToday) return false;
    const [h, m] = time.split(":").map(Number);
    const at = new Date(now);
    at.setHours(h, m, 0, 0);
    return Math.abs(now - at.getTime()) <= 60 * 60000;
  };
  const loading = MARData === undefined;

  const fetchPatientMAR = async () => {
    try {
      const results = await getMar(id, selectedDate.toLocaleDateString("en-CA"));
      setMARData(results);
    } catch (err) {
      console.error("Error fetching patient data:", err);
    }
  };

  useEffect(() => { fetchPatientMAR(); }, [id, selectedDate]);

  useEffect(() => {
    const fetchPatient = async () => {
      try {
        const response = await axios.get(`/api/patients/${id}`);
        setPatient(response.data);
      } catch (err) {
        console.error("Error fetching patient data:", err);
      }
    };
    fetchPatient();
  }, [id]);

  const handleSelectedDate = (move) => {
    setSelectedDate((dateBefore) => {
      const dateAfter = new Date(dateBefore);
      dateAfter.setDate(dateBefore.getDate() + move);
      return dateAfter;
    })
  }

  // open the discontinue dialog for an order
  const handleDiscontinue = (order) => {
    setDiscontinueOrder(order);
    setDiscontinueReason("");
    setDiscontinueErrors([]);
  };

  const closeDiscontinue = () => {
    if (!discontinuing) setDiscontinueOrder(null);
  };

  const confirmDiscontinue = async () => {
    if (!discontinueReason.trim()) {
      setDiscontinueErrors(["A reason is required."]);
      return;
    }
    setDiscontinuing(true);
    setDiscontinueErrors([]);
    try {
      await discontinueMedicationOrder(id, discontinueOrder.medicationOrderId, {
        reason: discontinueReason.trim(),
      });
      setDiscontinueOrder(null);
      await fetchPatientMAR();
    } catch (err) {
      const res = err.response;
      setDiscontinueErrors(
        res?.status === 400 && res.data?.errors
          ? res.data.errors
          : ["Could not discontinue the order. Try again."]
      );
    } finally {
      setDiscontinuing(false);
    }
  };

  // ---- display helpers (24-hour times throughout) ----
  const fmtTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  // "Nov 22, 00:00"
  const fmtDateTime = (iso) =>
    new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + fmtTime(iso);
  // "25 mg" or "650–975 mg"
  const fmtDose = (order) => `${order.dose}${order.doseMax ? "–" + order.doseMax : ""} ${order.doseUnit}`;
  // "Oakes, Shelby" from "Oakes,Shelby"
  const fmtName = (name) => name?.replace(/,\s*/, ", ") ?? "";
  // 240 -> "4 h", 90 -> "90 min"
  const fmtInterval = (min) => (min % 60 === 0 ? `${min / 60} h` : `${min} min`);

  // drug name and dose on one line, buttons on the right
  const orderTitle = (order, actions) => (
    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
      <div>
        <span className="fw-bold">{order.drug.genericName}</span>{" "}
        <span className="text-nowrap">{fmtDose(order)}</span>
      </div>
      {actions && <div className="d-flex gap-1 flex-shrink-0">{actions}</div>}
    </div>
  );

  // note on one line; click to show all of it (the chart panel always shows the full note)
  const orderNote = (order) => {
    if (!order.instructorNote) return null;
    const open = openNotes.has(order.medicationOrderId);
    const long = order.instructorNote.length > 40;
    return (
      <button
        type="button"
        className={`med-note ${open ? "open" : ""}`}
        onClick={() => long && toggleNote(order.medicationOrderId)}
        aria-expanded={long ? open : undefined}
        title={long && !open ? order.instructorNote : undefined}
      >
        <span className="med-note-text"><b>Note:</b> {order.instructorNote}</span>
        {long && <i className={`bi ${open ? "bi-chevron-up" : "bi-chevron-down"} ms-1`} aria-hidden="true" />}
      </button>
    );
  };

  const discontinueButton = (order) => (
    <button
      type="button"
      className="btn btn-sm btn-outline-danger py-0 px-2"
      onClick={() => handleDiscontinue(order)}
    >
      Discontinue
    </button>
  );

  // one cell per due time for a scheduled order (Scheduled and Discontinued tabs)
  const slotCells = (order) => viewTimes.map((time) => {
    const slot = order.slots.find((s) => s.dueTime === time);

    // card colour and the lines shown in it
    let className = '';
    let lines = [];
    if (slot?.dose?.status === 'Given') {
      const dose = slot.dose;
      className = dose.response ? style.given : style.responseDue;
      lines = [
        { text: `Given ${fmtTime(dose.givenAt ?? dose.chartedAt)}`, cls: 'fw-semibold' },
        { text: `${dose.doseGiven} ${order.doseUnit}` },
        { text: fmtName(dose.chartedBy?.fullName), cls: 'slot-sub' },
      ];
      if (!dose.response) lines.push({ text: 'Response due', cls: 'slot-flag' });
    } else if (slot?.dose?.status === 'NotGiven') {
      className = style.notGiven;
      lines = [
        { text: 'Not given', cls: 'fw-semibold' },
        { text: slot.dose.notGivenReason, cls: 'slot-sub' },
        { text: fmtName(slot.dose.chartedBy?.fullName), cls: 'slot-sub' },
      ];
    } else if (slot) {
      // not charted yet: due now within 60 minutes either side, overdue after that
      const minutesFromDue = (now - new Date(slot.dueAt).getTime()) / 60000;
      if (minutesFromDue > 60 || minutesFromDue >= -60) {
        const overdue = minutesFromDue > 60;
        className = overdue ? style.overdue : style.dueNow;
        lines = [
          { text: overdue ? 'Overdue' : 'Due now', cls: 'fw-semibold' },
          { text: fmtDose(order) },
        ];
      } else {
        // upcoming: dose and time only, like the OPOR MAR (no status word)
        className = style.due;
        lines = [
          { text: fmtDose(order), cls: 'fw-semibold' },
          { text: `@${time}`, cls: 'slot-sub' },
        ];
      }
    }

    return <td key={order.medicationOrderId + time} className='border-start align-middle'>
      {slot ?
        <button
          type="button"
          className="slot-btn w-100 border-0 bg-transparent p-0"
          onClick={() => setOpenSlot({ order, slot })}
          aria-label={`Open details for ${order.drug.genericName} at ${time}`}
        >
          <div className={`${className} slot-card`}>
            {lines.filter((l) => l.text).map((l, idx) => (
              <div key={`${order.medicationOrderId}-${time}-${idx}`} className={l.cls}>{l.text}</div>
            ))}
          </div>
        </button>
        : ''}
    </td>
  });

  // past PRN doses for an order, newest last
  const prnDoseList = (order) => (
    <>
      {/* list of past PRN doses for this order */}
      {order.prnDoses.length > 0 && (
        <ul className="list-unstyled small mt-2 mb-0">
          {order.prnDoses.map((dose) => (
            <li
              key={dose.administrationId}
              className={`border-top pt-1 mt-1 ${dose.status === "Given" && !dose.response ? style.responseDue + " px-1" : ""}`}
            >
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-start text-decoration-none"
                onClick={() => setOpenSlot({
                  order,
                  slot: { dueTime: dose.givenAt?.slice(11, 16) ?? null, dueAt: dose.givenAt, dose },
                  prn: true,
                })}
              >
                <span className="fw-semibold">{dose.status === "NotGiven" ? "Not given" : dose.status}</span>
                {" · "}{fmtDateTime(dose.givenAt)}
                {dose.prnReason && ` · ${dose.prnReason}`}
                {dose.doseGiven != null && ` · ${dose.doseGiven} ${order.doseUnit}`}
                {dose.status === "Given" && !dose.response && " · Response due"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  return (
    <div className='container mt-4'>
      <div className="d-flex align-items-center gap-3 mb-3">
        <h2 className="mb-0 fs-5 fw-semibold">Shift schedule{patient && " · " + patient.fullName}</h2>
        {canDiscontinue && (
          <Button size="sm" className="ms-auto" onClick={() => navigate(`/patients/${id}/order`)}>
            Add order
          </Button>
        )}
      </div>
      {/* patient banner, like the top of a real MAR: allergies always in view */}
      {patient && (
        <div className="patient-banner mb-3">
          {patient.bedNumber != null && <span>Bed {patient.bedNumber}</span>}
          {patient.patientWristId && <span>ID {patient.patientWristId}</span>}
          {patient.dob && <span>DOB {patient.dob}</span>}
          {patient.weight > 0 && <span>Wt {patient.weight} lb</span>}
          {allergyText(patient.allergies)
            ? <span className="allergy-flag"><i className="bi bi-exclamation-triangle-fill me-1" aria-hidden="true" />Allergies: {allergyText(patient.allergies)}</span>
            : <span className="allergy-none">No known allergies</span>}
        </div>
      )}
      <div className='d-md-flex justify-content-md-between'>
        <div className='me-md-3 mb-3 mb-md-0'>
          {/* left side: key for the status colours */}
          <div className='border rounded-3'>
            <div className="p-2 border-bottom">Key</div>
            <div className="d-flex flex-wrap flex-md-column p-2">
              {[
                { cls: style.due, id: 'upcoming', label: 'Upcoming' },
                { cls: style.dueNow, id: 'due-now', label: 'Due now (±60 min)' },
                { cls: style.overdue, id: 'overdue', label: 'Overdue' },
                { cls: style.given, id: 'given', label: 'Given' },
                { cls: style.responseDue, id: 'response-due', label: 'Response due' },
                { cls: style.notGiven, id: 'not-given', label: 'Not given' },
              ].map(({ cls, id, label }, idx, all) => (
                <span id={id} key={id} className={`d-flex align-items-center gap-1 text-nowrap ${idx !== all.length - 1 ? 'pe-2 pe-md-0' : ''}`}>
                  <i
                    className={cls.replace('rounded', '').replace('border-2', 'border-1')}
                    style={{ minWidth: '12px', minHeight: '12px', borderRadius: '3px', '--bs-border-width': '1.5px' }}
                  />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>
        <section aria-label="Time view" className='flex-grow-1'>
          {/* right side: time selected and table */}
          <div className='d-flex flex-wrap align-items-center mb-2'>
            <div className='fs-5 fw-bold'>
              Time view · {selectedDate.toLocaleDateString("en-US", {
                weekday: "short", month: "short", day: "2-digit",
              })}
            </div>
            <span className='ms-2'>
              {[
                { changeValue: -1, label: '<' },
                { changeValue: 1, label: '>' }
              ].map(({ changeValue, label }) =>
                <button
                  className='me-1 btn btn-outline-dark day-btn fw-bold'
                  onClick={() => handleSelectedDate(changeValue)}
                  key={"date-change-" + label + "-btn"}
                >
                  {label}
                </button>
              )}
              {!isToday && (
                <button className='btn btn-outline-dark day-btn fw-bold' onClick={() => setSelectedDate(new Date())}>
                  Today
                </button>
              )}
            </span>
          </div>
          {/* buttons for schedules, prn and discontinued */}
          <div className="btn-group mb-2" role="group" aria-label="Order view">
            {[
              { key: "Scheduled", label: `Scheduled (${scheduledOrders.length})` },
              { key: "PRN", label: `PRN (${prnOrders.length})` },
              { key: "Discontinued", label: `Discontinued (${discontinuedOrders.length})` },
            ].map(({ key, label }) => (
              <button
                key={key}
                type="button"
                className={`btn btn-sm ${activeView === key ? "btn-dark" : "btn-outline-dark"}`}
                onClick={() => setActiveView(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="border rounded-3 overflow-hidden">
            <Table borderless responsive className='m-0'>
              <thead>
                <tr key='head'>
                  <th scope="col" className='med-col'>Medication</th>
                  {viewTimes.map((time) => (
                    <th key={time} scope="col" className={`text-center border-start time-col ${isCurrentTime(time) ? "current-col" : ""}`}>
                      {time}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* section header row reflecting the active view */}
                <tr key={`head-${activeView}`}>
                  <td colSpan={1 + viewTimes.length} className="bg-primary-subtle text-primary-emphasis fw-bold border-top">
                    {activeView}
                  </td>
                </tr>

                {/* ---------------- SCHEDULED ---------------- */}
                {activeView === "Scheduled" && scheduledOrders.map((order) => (
                  <tr key={order.medicationOrderId} className="border-top">
                    <td className="med-cell">
                      {orderTitle(order, canDiscontinue && discontinueButton(order))}
                      <div className="med-meta">{order.route} · {order.form} · {order.frequency}</div>
                      <div className="med-meta text-nowrap">Started {fmtDateTime(order.startAt)}</div>
                      {orderNote(order)}
                    </td>
                    {slotCells(order)}
                  </tr>
                ))}

                {/* ---------------- PRN ---------------- */}
                {activeView === "PRN" && prnOrders.map((order) => (
                  <tr key={order.medicationOrderId} className="border-top">
                    <td className="med-cell">
                      {orderTitle(order, <>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary py-0 px-2"
                          onClick={() => setOpenSlot({ order, slot: { dueTime: null, dueAt: null, dose: null }, prn: true })}
                        >
                          Chart PRN
                        </button>
                        {canDiscontinue && discontinueButton(order)}
                      </>)}
                      <div className="med-meta">{order.route} · {order.form} · {order.frequency}</div>
                      {(order.prnReasons.length > 0 || order.minIntervalMinutes) && (
                        <div className="med-meta">
                          {order.prnReasons.length > 0 && `For ${order.prnReasons.join(", ").toLowerCase()}`}
                          {order.prnReasons.length > 0 && order.minIntervalMinutes && " · "}
                          {order.minIntervalMinutes && `at least ${fmtInterval(order.minIntervalMinutes)} apart`}
                        </div>
                      )}
                      {order.lastGivenAt && (
                        <div className="med-meta">
                          Last given {fmtDateTime(order.lastGivenAt)}
                          {order.nextAllowedAt && ` · next allowed ${fmtTime(order.nextAllowedAt)}`}
                        </div>
                      )}
                      {orderNote(order)}

                      {prnDoseList(order)}
                    </td>
                  </tr>
                ))}

                {/* ---------------- DISCONTINUED ---------------- */}
                {/* like OPOR's Discontinued groups: doses charted before the stop stay visible */}
                {activeView === "Discontinued" && discontinuedOrders.map((order) => (
                  <tr key={order.medicationOrderId} className="border-top discontinued-row">
                    <td className="med-cell">
                      <div className="mb-1">
                        <span className="fw-bold text-decoration-line-through">{order.drug.genericName}</span>{" "}
                        <span className="text-nowrap">{fmtDose(order)}</span>
                        {order.orderType === "PRN" && <span className="badge text-bg-light border ms-2">PRN</span>}
                      </div>
                      <div className="med-meta">{order.route} · {order.form} · {order.frequency}</div>
                      {order.discontinuedAt && (
                        <div className="med-meta">
                          Discontinued {fmtDateTime(order.discontinuedAt)}
                          {order.discontinuedBy?.fullName && ` by ${fmtName(order.discontinuedBy.fullName)}`}
                        </div>
                      )}
                      {order.discontinueReason && <div className="med-meta">Reason: {order.discontinueReason}</div>}
                      {order.orderType === "PRN" && prnDoseList(order)}
                    </td>
                    {order.orderType === "Scheduled"
                      ? slotCells(order)
                      : viewTimes.map((time) => <td key={order.medicationOrderId + time} className="border-start" />)}
                  </tr>
                ))}

                {/* empty states */}
                {((activeView === "Scheduled" && scheduledOrders.length === 0) ||
                  (activeView === "PRN" && prnOrders.length === 0) ||
                  (activeView === "Discontinued" && discontinuedOrders.length === 0)) && (
                    <tr>
                      <td colSpan={1 + viewTimes.length} className="text-center text-muted py-3">
                        {loading ? "Loading…" : `No ${activeView.toLowerCase()} orders.`}
                      </td>
                    </tr>
                  )}
              </tbody>
            </Table>
          </div>
        </section>
      </div>
      {/* discontinue dialog */}
      <Modal show={!!discontinueOrder} onHide={closeDiscontinue} centered>
        <Modal.Header closeButton>
          <Modal.Title className="fs-5">Discontinue {discontinueOrder?.drug.genericName}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p className="small text-muted mb-2">
            The order stays on the MAR under Discontinued, and no more doses can be charted on it.
          </p>
          <Form.Label className="small mb-1">Reason</Form.Label>
          <Form.Control
            as="textarea"
            rows={2}
            autoFocus
            placeholder="e.g. Pain controlled. No longer needed."
            value={discontinueReason}
            onChange={(e) => setDiscontinueReason(e.target.value)}
          />
          {discontinueErrors.length > 0 && (
            <div className="alert alert-danger py-2 small mt-2 mb-0">
              <ul className="mb-0 ps-3">{discontinueErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="outline-secondary" onClick={closeDiscontinue} disabled={discontinuing}>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirmDiscontinue} disabled={discontinuing}>
            {discontinuing ? "Discontinuing…" : "Discontinue"}
          </Button>
        </Modal.Footer>
      </Modal>

      <SidePanel
        openSlot={openSlot}
        patientId={id}
        patient={patient}
        onClose={() => setOpenSlot(null)}
        onCharted={(updatedDose) => {
          fetchPatientMAR();
          // update the open panel with the new dose
          if (updatedDose) {
            setOpenSlot((prev) => prev ? { ...prev, slot: { ...prev.slot, dose: updatedDose } } : prev);
          }
        }}
      />
    </div >
  )
}

export default ShiftSchedule

const style = {
  given: 'bg-success-subtle text-success border-success rounded border border-2',
  notGiven: 'bg-secondary-subtle border-secondary rounded border border-2',
  due: 'due-slot rounded border border-2',
  dueNow: 'due-now-slot rounded border border-2',
  overdue: 'bg-danger-subtle border-danger rounded border border-2',
  responseDue: 'bg-warning-subtle border-warning rounded border border-2',
}