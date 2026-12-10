import { Navigate, Outlet, useLocation } from "react-router-dom";

/**
 * Patient pages need the rotation and shift picked on the Patients page.
 * They are kept in this tab's sessionStorage, which is empty in a new tab or
 * one the browser restored, so send the user to pick them first. The Patients
 * page sends them back to where they were going once both are picked.
 */
const RequireRotation = () => {
  const location = useLocation();

  let picked = false;
  try {
    picked = !!sessionStorage.getItem("selectedRotation") && !!sessionStorage.getItem("selectedShift");
  } catch {
    picked = false;
  }

  if (picked) {
    return <Outlet />;
  }

  return <Navigate to="/patients" replace state={{ from: location.pathname + location.search }} />;
};

export default RequireRotation;
