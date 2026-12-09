import { useEffect, useState } from 'react';
import { useUser } from '../context/UserContext';
import { createAdministration, saveResponse } from '../utils/api';
import PatientResponse from './PatientResponse';
import TimeInput24, { isValidTime } from './TimeInput24';
import { allergyText } from '../utils/marFormat';

// response values from the backend, shown as words
const RESPONSE_LABELS = {
  Effective: "Effective",
  PartiallyEffective: "Partially effective",
  NotEffective: "Not effective",
};
const NOT_GIVEN_REASONS = [
  "Patient refused",
  "Held: vital signs outside order parameters",
  "NPO",
  "Medication unavailable",
  "Patient off unit",
  "Other",
];

// build the fields shown in the side panel
const buildPanel = (order, slot) => {
  const dose = slot.dose;
  const started = new Date(order.startAt);

  const fmtDateTime = (iso) => {
    if (!iso) return null;
    const d = new Date(iso);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
      ", " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  };

  const fmtDue = slot.dueAt ? fmtDateTime(slot.dueAt) : slot.dueTime;

  // "Oakes, Shelby" from "Oakes,Shelby" (space after the comma)
  const chartedBy = dose?.chartedBy?.fullName?.replace(/,\s*/, ", ") ?? null;

  return {
    medication: order.drug.genericName,
    // same layout as the shift schedule
    dose: `${order.dose}${order.doseMax ? "–" + order.doseMax : ""} ${order.doseUnit}`,
    subtitle: `${order.route} · ${order.form} · ${order.frequency}`,
    started: fmtDateTime(started.toISOString()),
    status: dose?.status === "NotGiven" ? "Not given" : (dose?.status ?? "Due"),
    due: fmtDue,
    time: dose?.givenAt ? fmtDateTime(dose.givenAt) : null,
    doseGiven: dose?.doseGiven != null ? `${dose.doseGiven} ${order.doseUnit}, ${order.route}` : null,
    chartedBy,
    comment: dose?.comment ?? null,
    notGivenReason: dose?.notGivenReason ?? null,
    prnReason: dose?.prnReason ?? null,
    response: dose?.response ?? null,
  };
};

// "Dec 9, 20:00"
const fmtWhen = (iso) => {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
    ", " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
};

const SidePanel = ({ openSlot, patientId, patient, onClose, onCharted }) => {
  const [status, setStatus] = useState("Given");
  const [doseGiven, setDoseGiven] = useState("");
  const [notGivenReason, setNotGivenReason] = useState(NOT_GIVEN_REASONS[0]);
  // given date (YYYY-MM-DD) and 24-hour time (HH:MM), kept apart so the time is always 24-hour
  const [givenDate, setGivenDate] = useState("");
  const [givenTime, setGivenTime] = useState("");
  const [prnReason, setPrnReason] = useState("");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [response, setResponse] = useState({});
  const [savingResponse, setSavingResponse] = useState(false);
  const [responseErrors, setResponseErrors] = useState([]);

  const { user } = useUser();
  const canChart = (user?.roles ?? []).some((r) => ["Admin", "Instructor", "Nurse"].includes(r));

  const getRotationId = () => {
    try {
      const stored = sessionStorage.getItem("selectedRotation");
      return stored ? JSON.parse(stored).rotationId : null;
    } catch {
      return null;
    }
  };

  // reset form whenever a different slot opens
  useEffect(() => {
    if (!openSlot) return;
    const n = new Date();
    setStatus("Given");
    setDoseGiven(String(openSlot.order.dose ?? ""));
    setNotGivenReason(NOT_GIVEN_REASONS[0]);
    setGivenDate(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`);
    setGivenTime(`${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`);
    setPrnReason(openSlot.order.prnReasons?.[0] ?? "");
    setComment("");
    setErrors([]);
    setWarnings([]);
    setResponse(openSlot.slot.dose?.response ?? {});
    setResponseErrors([]);
  }, [openSlot]);

  // body scroll + escape
  useEffect(() => {
    if (!openSlot) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [openSlot, onClose]);

  if (!openSlot) return null;

  const { order, slot, prn } = openSlot;
  const isPRN = !!prn || order.orderType === "PRN";
  const isChartable = canChart && !slot.dose;
  const canRespond = canChart && slot.dose?.status === "Given";
  const d = buildPanel(order, slot);

  const buildBody = (overrideWarnings = []) => {
    // local date and time, sent as UTC
    const givenAt = new Date(`${givenDate}T${givenTime}`).toISOString();
    const base = {
      status: isPRN ? "Given" : status,
      givenAt,
      comment: comment.trim() || null,
      rotationId: Number(getRotationId()),
      warningsOverridden: overrideWarnings,
    };
    if (isPRN) {
      return {
        ...base,
        status: "Given",
        doseGiven: Number(doseGiven),
        prnReason,
        notGivenReason: null,
      };
    }
    if (status === "Given") {
      return {
        ...base,
        dueAt: slot.dueAt,
        doseGiven: Number(doseGiven),
        notGivenReason: null,
      };
    }
    return {
      ...base,
      dueAt: slot.dueAt,
      doseGiven: null,
      notGivenReason,
    };
  };

  const clearWarnings = () => {
    if (warnings.length) setWarnings([]);
  }

  const validate = () => {
    const errs = [];
    const rotationId = getRotationId();
    if (!givenDate) errs.push("Pick a given date.");
    if (!isValidTime(givenTime)) errs.push("Enter the given time as HH:MM (24-hour), e.g. 17:23.");
    if (!(Number(rotationId) > 0)) errs.push("No rotation selected. Please select a rotation first.");
    if (isPRN || status === "Given") {
      if (!(Number(doseGiven) > 0)) errs.push("Enter a dose above 0.");
    }
    if (isPRN && !prnReason) errs.push("Pick a PRN reason.");
    if (!isPRN && status === "NotGiven" && !notGivenReason) errs.push("Pick a not-given reason.");
    setErrors(errs);
    return errs.length === 0;
  };

  const submit = async (overrideWarnings = []) => {
    if (overrideWarnings.length === 0 && !validate()) return;
    setSaving(true);
    setErrors([]);
    try {
      const newDose = await createAdministration(patientId, order.medicationOrderId, buildBody(overrideWarnings));
      onCharted?.(newDose);
    } catch (err) {
      const res = err.response;
      if (res?.status === 409 && res.data?.warnings) {
        setWarnings(res.data.warnings);
      } else if (res?.status === 400 && res.data?.errors) {
        setErrors(res.data.errors);
      } else {
        setErrors(["Could not chart the dose. Try again."]);
      }
    } finally {
      setSaving(false);
    }
  };

  // save the patient response for this dose
  const submitResponse = async () => {
    if (!response.effective) {
      setResponseErrors(["Pick a patient response."]);
      return;
    }
    setSavingResponse(true);
    setResponseErrors([]);
    try {
      const updatedDose = await saveResponse(patientId, order.medicationOrderId, slot.dose.administrationId, {
        effective: response.effective,
        painScore: response.painScore ?? null,
        comment: response.comment?.trim() || null,
      });
      onCharted?.({ ...slot.dose, ...updatedDose });
    } catch (err) {
      const res = err.response;
      if (res?.status === 400 && res.data?.errors) {
        setResponseErrors(res.data.errors);
      } else {
        setResponseErrors(["Could not save the response. Try again."]);
      }
    } finally {
      setSavingResponse(false);
    }
  };

  return (
    <>
      <div className="slot-panel-backdrop" onClick={onClose} />
      <aside className="slot-panel" role="dialog" aria-modal="true" aria-label="Dose details">
        <div className="slot-panel-header d-flex justify-content-between align-items-start p-3 border-bottom">
          <div className="fw-bold">{slot.dose ? "Charted dose" : isPRN ? "Chart PRN" : "Chart dose"}</div>
          <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
        </div>

        <div className="slot-panel-body p-3">
          <div>
            <span className="fw-bold">{d.medication}</span>{" "}
            <span className="text-nowrap">{d.dose}</span>
          </div>
          <div className="text-muted small">{d.subtitle}</div>
          <div className="text-muted small mb-2">Started {d.started}</div>

          {/* allergies, so the student checks them before giving anything */}
          {patient && (
            allergyText(patient.allergies)
              ? <div className="small fw-semibold text-danger mb-2">
                  <i className="bi bi-exclamation-triangle-fill me-1" aria-hidden="true" />
                  Allergies: {allergyText(patient.allergies)}
                </div>
              : <div className="small text-muted mb-2">No known allergies</div>
          )}

          {/* what is being charted: the due time, or PRN timing */}
          {!slot.dose && !isPRN && slot.dueAt && (
            <div className="small mb-3"><b>Dose due:</b> {fmtWhen(slot.dueAt)}</div>
          )}
          {!slot.dose && isPRN && (
            <div className="small mb-3">
              {order.lastGivenAt
                ? <><b>Last given:</b> {fmtWhen(order.lastGivenAt)}</>
                : <><b>Last given:</b> not given yet</>}
              {order.nextAllowedAt && <> · <b>next allowed</b> {fmtWhen(order.nextAllowedAt)}</>}
            </div>
          )}

          {/* instructor's note on the order, e.g. hold parameters */}
          {order.instructorNote && (
            <div className="alert alert-info py-2 px-2 small mb-3">
              <b>Note:</b> {order.instructorNote}
            </div>
          )}

          {slot.dose && (
            <dl className="row mb-3 small">
              <dt className="col-4 text-muted fw-normal">Status</dt>
              <dd className="col-8">{d.status}</dd>

              {d.due && (<>
                <dt className="col-4 text-muted fw-normal">Due</dt>
                <dd className="col-8">{d.due}</dd>
              </>)}

              {d.time && (<>
                <dt className="col-4 text-muted fw-normal">Given at</dt>
                <dd className="col-8">{d.time}</dd>
              </>)}

              {d.doseGiven && (<>
                <dt className="col-4 text-muted fw-normal">Dose</dt>
                <dd className="col-8">{d.doseGiven}</dd>
              </>)}

              {d.chartedBy && (<>
                <dt className="col-4 text-muted fw-normal">Charted by</dt>
                <dd className="col-8">{d.chartedBy}</dd>
              </>)}

              {d.notGivenReason && (<>
                <dt className="col-4 text-muted fw-normal">Reason</dt>
                <dd className="col-8">{d.notGivenReason}</dd>
              </>)}

              {d.prnReason && (<>
                <dt className="col-4 text-muted fw-normal">Reason</dt>
                <dd className="col-8">{d.prnReason}</dd>
              </>)}

              {d.response && (<>
                <dt className="col-4 text-muted fw-normal">Response</dt>
                <dd className="col-8">
                  {RESPONSE_LABELS[d.response.effective] ?? d.response.effective}
                  {d.response.painScore != null && ` · pain ${d.response.painScore}/10`}
                  {(d.response.respondedBy?.fullName || d.response.respondedAt) && (
                    <div className="text-muted">
                      {d.response.respondedBy?.fullName && d.response.respondedBy.fullName.replace(/,\s*/, ", ")}
                      {d.response.respondedBy?.fullName && d.response.respondedAt && ", "}
                      {d.response.respondedAt && fmtWhen(d.response.respondedAt)}
                    </div>
                  )}
                  {d.response.comment && <div className="text-muted">{d.response.comment}</div>}
                </dd>
              </>)}

              {d.comment && (<>
                <dt className="col-4 text-muted fw-normal">Comment</dt>
                <dd className="col-8">{d.comment}</dd>
              </>)}
            </dl>
          )}

          {isChartable && (
            <div className="chart-form">
              {!isPRN && (
                <div className="mb-2">
                  <label className="form-label small mb-1">Status</label>
                  <select className="form-select form-select-sm" value={status} onChange={(e) => {
                    setStatus(e.target.value);
                    clearWarnings();
                  }}>
                    <option value="Given">Given</option>
                    <option value="NotGiven">Not given</option>
                  </select>
                </div>
              )}

              {(isPRN || status === "Given") && (
                <div className="mb-2">
                  <label className="form-label small mb-1">Dose given ({order.doseUnit})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="form-control form-control-sm"
                    value={doseGiven}
                    onChange={(e) => {
                      setDoseGiven(e.target.value);
                      clearWarnings();
                    }}
                  />
                  {order.doseMax != null && (
                    <div className="form-text">Order range: {order.dose}–{order.doseMax} {order.doseUnit}</div>
                  )}
                </div>
              )}

              {!isPRN && status === "NotGiven" && (
                <div className="mb-2">
                  <label className="form-label small mb-1">Not given reason</label>
                  <select className="form-select form-select-sm" value={notGivenReason} onChange={(e) => {
                    setNotGivenReason(e.target.value)
                    clearWarnings();
                  }}>
                    {NOT_GIVEN_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              )}

              {isPRN && (
                <div className="mb-2">
                  <label className="form-label small mb-1">PRN reason</label>
                  <select className="form-select form-select-sm" value={prnReason} onChange={(e) => {
                    setPrnReason(e.target.value);
                    clearWarnings();
                  }}>
                    {(order.prnReasons ?? []).map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              )}

              <div className="mb-2">
                <label className="form-label small mb-1">Given at</label>
                <div className="d-flex gap-2">
                  <input
                    type="date"
                    className="form-control form-control-sm"
                    value={givenDate}
                    onChange={(e) => {
                      setGivenDate(e.target.value);
                      clearWarnings();
                    }}
                  />
                  <TimeInput24
                    size="sm"
                    value={givenTime}
                    onChange={(t) => {
                      setGivenTime(t);
                      clearWarnings();
                    }}
                  />
                </div>
              </div>

              <div className="mb-2">
                <label className="form-label small mb-1">Comment</label>
                <textarea
                  className="form-control form-control-sm"
                  rows={2}
                  value={comment}
                  onChange={(e) => {
                    setComment(e.target.value)
                    clearWarnings();
                  }}
                  placeholder="e.g. HR 72, BP 118/76."
                />
              </div>

              {errors.length > 0 && (
                <div className="alert alert-danger py-2 small mb-2">
                  <ul className="mb-0 ps-3">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </div>
              )}

              {warnings.length > 0 && (
                <div className="alert alert-warning py-2 small mb-2">
                  <div className="fw-semibold mb-1">Warnings — chart anyway?</div>
                  <ul className="mb-2 ps-3">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                  {!comment.trim() && (
                    <div className="mb-2">Add a comment saying why, then chart anyway.</div>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-warning"
                    disabled={saving || !comment.trim()}
                    onClick={() => submit(warnings)}
                  >
                    Chart anyway
                  </button>
                </div>
              )}

              <button
                type="button"
                className="btn btn-sm btn-primary w-100"
                disabled={saving || warnings.length > 0}
                onClick={() => submit([])}
              >
                {saving ? "Saving…" : "Chart dose"}
              </button>
            </div>
          )}

          {!isChartable && !slot.dose && (
            <div className="text-muted small mt-2">
              {canChart ? "This slot is not chartable." : "You do not have permission to chart this dose."}
            </div>
          )}

          {/* patient response for a given dose */}
          {canRespond && (
            <div className="border-top pt-3 mt-3">
              <PatientResponse
                value={response}
                onChange={(v) => {
                  setResponse(v);
                }}
              />

              {responseErrors.length > 0 && (
                <div className="alert alert-danger py-2 small mb-2">
                  <ul className="mb-0 ps-3">{responseErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </div>
              )}

              <button
                type="button"
                className="btn btn-sm btn-primary w-100"
                disabled={savingResponse}
                onClick={submitResponse}
              >
                {savingResponse ? "Saving…" : "Save response"}
              </button>
            </div>
          )}
        </div>

        <div className="slot-panel-footer p-3 border-top text-end">
          <button type="button" className="btn btn-outline-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </aside>
    </>
  );
};

export default SidePanel;