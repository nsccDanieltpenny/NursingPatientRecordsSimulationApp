import { useEffect, useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';
import Table from 'react-bootstrap/Table';
import { useNavigate, useParams } from 'react-router-dom';
import SidePanel from "../../components/SidePanel";
import { useUser } from '../../context/UserContext';
import "../../css/mar_shift_schedule_styles.css";
import axios, { discontinueMedicationOrder, getMar } from "../../utils/api";

// shift schedule page for one patient
const ShiftSchedule = () => {
  // patient id from the url
  const { id } = useParams();
  const navigate = useNavigate();
  const [MARData, setMARData] = useState();
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [ordersTimes, setOrdersTimes] = useState()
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

  const fetchPatientMAR = async () => {
    try {
      const results = await getMar(id, selectedDate.toLocaleDateString("en-CA"));
      setMARData(results);
      setOrdersTimes([...new Set(results.orders.flatMap((o) => o.dueTimes ?? []))].sort());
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
      <div className='d-md-flex justify-content-md-between'>
        <div className='me-md-3 mb-3 mb-md-0'>
          {/* left side: key for the status colours */}
          <div className='border rounded-3'>
            <div className="p-2 border-bottom">Key</div>
            <div className="d-flex flex-wrap flex-md-column p-2">
              {[
                { cls: style.given, id: 'given', label: 'Given' },
                { cls: style.notGiven, id: 'not-given', label: 'Not Given' },
                { cls: style.dueNow, id: 'due-now', label: 'Due now (±60 min)' },
                { cls: style.overdue, id: 'overdue', label: 'Overdue' },
                { cls: style.responseDue, id: 'response-due', label: 'Response due' },
              ].map(({ cls, id, label }, idx) => (
                <span id={id} key={id} className={`d-flex align-items-center gap-1 text-nowrap ${idx !== 4 ? 'pe-2 pe-md-0' : ''}`}>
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
                  <th scope="col" className='col-5'>Medication</th>
                  {activeView === "Scheduled" && ordersTimes ? ordersTimes.map(time => <th key={time} scope="col" className='text-center col-2 border-start'>{time}</th>) : ''}
                </tr>
              </thead>
              <tbody>
                {/* section header row reflecting the active view */}
                <tr key={`head-${activeView}`}>
                  <td colSpan={activeView === "Scheduled" ? 1 + (ordersTimes?.length || 0) : 1} className="bg-primary-subtle text-primary-emphasis fw-bold border-top">
                    {activeView}
                  </td>
                </tr>

                {/* ---------------- SCHEDULED ---------------- */}
                {activeView === "Scheduled" && scheduledOrders.map((order) => (
                  <tr key={order.medicationOrderId} className="border-top">
                    <td>
                      <b>{order.drug.genericName}</b>
                      <div>
                        {order.dose}{order.doseMax ? "–" + order.doseMax : ""} {order.doseUnit}, {order.route}, {order.form}, {order.frequency}
                        {order.dueTimes.length ? `, ${order.dueTimes.map((d) => `@${d}`).join(" & ")}` : ""}
                        {" · started "}
                        {new Date(order.startAt).toLocaleDateString("en-US", {
                          month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
                        }).replace(",", "")}
                      </div>
                      {order.instructorNote && (
                        <div className="small text-body-secondary"><b>Note:</b> {order.instructorNote}</div>
                      )}
                      {canDiscontinue && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger mt-1"
                          onClick={() => handleDiscontinue(order)}
                        >
                          Discontinue
                        </button>
                      )}
                    </td>
                    {ordersTimes?.length ? ordersTimes.map((time) => {
                      const slot = order.slots.find((s) => s.dueTime === time);

                      let className = ''
                      let card = []
                      let dueLabel = 'Due'
                      if (slot) {
                        if (slot?.dose) {
                          if (slot?.dose?.status === 'Given') {
                            const dosegiven = `${slot?.dose?.doseGiven} ${order.doseUnit}`
                            const status = `${slot?.dose?.status} ${slot?.dose?.chartedAt &&
                              new Date(slot.dose.chartedAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              })}`
                            const chartedBy = slot.dose.chartedBy?.fullName?.replace(/,\s*/, ", ") ?? '';
                            if (!slot.dose.response) {
                              className = style.responseDue;
                              card.push(dosegiven, status, chartedBy, 'Response due');
                            } else {
                              className = style.given;
                              card.push(dosegiven, status, chartedBy);
                            }
                          }
                          else if (slot?.dose?.status === 'NotGiven') {
                            className = style.notGiven
                            card.push('Not Given')
                          }
                        } else {
                          // not charted yet: due now within 60 minutes either side, overdue after that
                          const minutesFromDue = (now - new Date(slot.dueAt).getTime()) / 60000;
                          if (minutesFromDue > 60) {
                            className = style.overdue;
                            dueLabel = 'Overdue';
                          } else if (minutesFromDue >= -60) {
                            className = style.dueNow;
                            dueLabel = 'Due now';
                          } else {
                            className = style.due;
                          }
                        }
                      }
                      return <td key={order.medicationOrderId + time} className='border-start'>
                        {order.dueTimes.includes(time) ?
                          <button
                            type="button"
                            className={`slot-btn w-100 border-0 bg-transparent p-0 ${className}`}
                            onClick={() => setOpenSlot({ order, slot })}
                            aria-label={`Open details for ${order.drug.genericName} at ${time}`}
                          >
                            <div className={className + ' text-nowrap text-center p-1'}>
                              {slot && !slot.dose ? (
                                <>
                                  <div className={dueLabel !== 'Due' ? 'fw-semibold' : ''}>{dueLabel}</div>
                                  <div>@{time}</div>
                                  <div>{order.dose}{order.doseMax ? "–" + order.doseMax : ""} {order.doseUnit}</div>
                                </>
                              ) : (
                                card.map((i, idx) => <div key={`${order.medicationOrderId}-${time}-${idx}`}>{i}</div>)
                              )}
                            </div>
                          </button>
                          : ''}
                      </td>
                    }) : null}
                  </tr>
                ))}

                {/* ---------------- PRN ---------------- */}
                {activeView === "PRN" && prnOrders.map((order) => (
                  <tr key={order.medicationOrderId} className="border-top">
                    <td>
                      <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
                        <div>
                          <b>{order.drug.genericName}</b>
                          <div>
                            {order.dose}{order.doseMax ? "–" + order.doseMax : ""} {order.doseUnit}, {order.route}, {order.form}, {order.frequency}
                            {order.prnReasons.length ? ` · PRN for ${order.prnReasons.join(", ")}` : ""}
                            {order.minIntervalMinutes ? ` · min interval ${order.minIntervalMinutes} min` : ""}
                          </div>
                          {order.instructorNote && (
                            <div className="small text-body-secondary"><b>Note:</b> {order.instructorNote}</div>
                          )}
                          {order.lastGivenAt && (
                            <div className="small text-muted">
                              Last given {new Date(order.lastGivenAt).toLocaleString("en-US", {
                                month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
                              })}
                              {order.nextAllowedAt && ` · next allowed ${new Date(order.nextAllowedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}`}
                            </div>
                          )}
                          {canDiscontinue && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger mt-1"
                              onClick={() => handleDiscontinue(order)}
                            >
                              Discontinue
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary"
                          onClick={() => setOpenSlot({ order, slot: { dueTime: null, dueAt: null, dose: null }, prn: true })}
                        >
                          Chart PRN
                        </button>
                      </div>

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
                                <span className="fw-semibold">{dose.status}</span>
                                {" · "}{new Date(dose.givenAt).toLocaleString("en-US", {
                                  month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
                                })}
                                {dose.prnReason && ` · ${dose.prnReason}`}
                                {dose.doseGiven != null && ` · ${dose.doseGiven} ${order.doseUnit}`}
                                {dose.status === "Given" && !dose.response && " · Response due"}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}

                {/* ---------------- DISCONTINUED ---------------- */}
                {activeView === "Discontinued" && discontinuedOrders.map((order) => (
                  <tr key={order.medicationOrderId} className="border-top text-muted">
                    <td colSpan={1 + (ordersTimes?.length || 0)}>
                      <b className="text-decoration-line-through">{order.drug.genericName}</b>
                      <div>
                        {order.dose}{order.doseMax ? "–" + order.doseMax : ""} {order.doseUnit}, {order.route}, {order.form}, {order.frequency}
                        {order.discontinuedAt && (
                          <> · discontinued {new Date(order.discontinuedAt).toLocaleString("en-US", {
                            month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
                          })}</>
                        )}
                      </div>
                      {(order.discontinueReason || order.discontinuedBy?.fullName) && (
                        <div className="small">
                          {order.discontinueReason && <>Reason: {order.discontinueReason}</>}
                          {order.discontinueReason && order.discontinuedBy?.fullName && " · "}
                          {order.discontinuedBy?.fullName && <>By {order.discontinuedBy.fullName.replace(/,\s*/, ", ")}</>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}

                {/* empty states */}
                {((activeView === "Scheduled" && scheduledOrders.length === 0) ||
                  (activeView === "PRN" && prnOrders.length === 0) ||
                  (activeView === "Discontinued" && discontinuedOrders.length === 0)) && (
                    <tr>
                      <td colSpan={activeView === "Scheduled" ? 1 + (ordersTimes?.length || 0) : 1} className="text-center text-muted py-3">
                        No {activeView.toLowerCase()} orders.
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