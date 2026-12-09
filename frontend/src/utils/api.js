import axios from "axios";
import msalInstance from "../msalInstance";
import { loginRequest } from "../authConfig";

const APIHOST = import.meta.env.VITE_API_URL;
const IMAGEHOST = import.meta.env.VITE_FUNCTION_URL;

const api = axios.create({
  baseURL: APIHOST,
});

// axios instance for image function host (attach MSAL token like `api`)
const imageApi = axios.create({
  baseURL: IMAGEHOST,
});

// Add request interceptor to include MSAL token
api.interceptors.request.use(
  async (config) => {
    const accounts = msalInstance.getAllAccounts();
    const adminCampusId = localStorage.getItem("adminCampusId");
    if (adminCampusId) {
      config.headers["X-Campus-Id"] = adminCampusId;
    }
    if (accounts.length > 0) {
      try {
        const response = await msalInstance.acquireTokenSilent({
          ...loginRequest,
          account: accounts[0],
        });
        config.headers.Authorization = `Bearer ${response.accessToken}`;
      } catch (error) {
        console.error("Error acquiring token silently:", error);
        // If silent token acquisition fails, redirect to login
        if (error.name === "InteractionRequiredAuthError") {
          await msalInstance.acquireTokenRedirect(loginRequest);
        }
      }
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

// Add response interceptor to handle 401 errors
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      // Try to acquire a new token
      const accounts = msalInstance.getAllAccounts();
      if (accounts.length > 0) {
        try {
          const response = await msalInstance.acquireTokenSilent({
            ...loginRequest,
            account: accounts[0],
          });
          originalRequest.headers.Authorization = `Bearer ${response.accessToken}`;
          return api(originalRequest);
        } catch (tokenError) {
          console.error("Token refresh failed:", tokenError);
          // Only logout if token refresh fails with interaction required
          if (tokenError.name === "InteractionRequiredAuthError") {
            window.location.href = "/";
          }
        }
      } else {
        // No accounts, redirect to login
        window.location.href = "/";
      }
    }
    return Promise.reject(error);
  },
);

// Mirror interceptors for imageApi to attach tokens and handle 401s
imageApi.interceptors.request.use(
  async (config) => {
    const accounts = msalInstance.getAllAccounts();
    const adminCampusId = localStorage.getItem("adminCampusId");
    if (adminCampusId) {
      config.headers["X-Campus-Id"] = adminCampusId;
    }
    if (accounts.length > 0) {
      try {
        const response = await msalInstance.acquireTokenSilent({
          ...loginRequest,
          account: accounts[0],
        });
        config.headers.Authorization = `Bearer ${response.accessToken}`;
      } catch (error) {
        console.error("Error acquiring token silently (imageApi):", error);
        if (error.name === "InteractionRequiredAuthError") {
          await msalInstance.acquireTokenRedirect(loginRequest);
        }
      }
    }
    return config;
  },
  (error) => Promise.reject(error),
);

imageApi.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      const accounts = msalInstance.getAllAccounts();
      if (accounts.length > 0) {
        try {
          const response = await msalInstance.acquireTokenSilent({
            ...loginRequest,
            account: accounts[0],
          });
          originalRequest.headers.Authorization = `Bearer ${response.accessToken}`;
          return imageApi(originalRequest);
        } catch (tokenError) {
          console.error("Token refresh failed (imageApi):", tokenError);
          if (tokenError.name === "InteractionRequiredAuthError") {
            window.location.href = "/login";
          }
        }
      } else {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  },
);

// Image upload function
export const uploadPatientImage = async (imageFile) => {
  const formData = new FormData();
  formData.append("image", imageFile);
  const response = await imageApi.post("/api/ImageUpload", formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
  });
  return response.data;
};

// Get image URL function
export const getPatientImageUrl = async (imageFilename) => {
  const safeFilename = encodeURIComponent(imageFilename);
  const response = await imageApi.get(`/api/GetImageUrl/${safeFilename}`);
  return response.data;
};

// Delete an image blob (used after a patient's image is replaced)
export const deletePatientImage = async (imageFilename) => {
  const safeFilename = encodeURIComponent(imageFilename);
  const response = await imageApi.delete(`/api/DeleteImage/${safeFilename}`);
  return response.data;
};

// Point a patient at a newly uploaded image (Admin only). Returns previousImageFilename.
export const updatePatientImage = async (patientId, imageFilename) => {
  const response = await api.put(`/api/patients/${patientId}/image`, {
    imageFilename,
  });
  return response.data;
};

// DoctorOrder API methods
export const getDoctorOrders = async (patientId) => {
  const response = await api.get(`/api/patients/${patientId}/doctororders`);
  return response.data;
};

export const createDoctorOrder = async (patientId, orderText) => {
  const response = await api.post(`/api/patients/${patientId}/doctororders`, {
    orderText,
    patientId,
  });
  return response.data;
};

export const updateDoctorOrder = async (patientId, orderId, orderText) => {
  const response = await api.put(
    `/api/patients/${patientId}/doctororders/${orderId}`,
    { orderText, patientId, doctorOrderId: orderId },
  );
  return response.data;
};

export const markDoctorOrderRead = async (patientId, orderId) => {
  await api.post(`/api/patients/${patientId}/doctororders/${orderId}/read`);
};

export const deleteDoctorOrder = async (patientId, orderId) => {
  await api.delete(`/api/patients/${patientId}/doctororders/${orderId}`);
};

export const getUnreadDoctorOrderCount = async (patientId) => {
  const orders = await getDoctorOrders(patientId);
  return orders.filter((order) => !order.readAt).length;
};

// MAR: shift schedule for one patient and day (contract: docs/MAR-API.md).
// Set VITE_USE_MOCK_MAR=true in frontend/.env to use the sample until the backend route is ready.
export const getMar = async (patientId, date) => {
  if (import.meta.env.VITE_USE_MOCK_MAR === "true") {
    const { default: sample } = await import("../mock/mar-sample.json");
    return {
      ...sample,
      patientId: Number(patientId),
      date: date ?? sample.date,
    };
  }
  const response = await api.get(`/api/patients/${patientId}/mar`, {
    params: { date },
  });
  return response.data;
};

// MAR: drug search by generic or brand name (contract: docs/MAR-API.md).
// uses the sample when VITE_USE_MOCK_MAR=true
export const searchDrugs = async (search) => {
  if (import.meta.env.VITE_USE_MOCK_MAR === "true") {
    const { default: drugs } = await import("../mock/drugs-sample.json");
    const text = search.toLowerCase();
    // match generic name or any brand name, up to 10
    return drugs
      .filter(
        (d) =>
          d.genericName.toLowerCase().includes(text) ||
          d.brandNames.some((b) => b.toLowerCase().includes(text)),
      )
      .slice(0, 10);
  }
  const response = await api.get("/api/drugs", { params: { search } });
  return response.data;
};

// MAR: add one medication order for a patient (contract: docs/MAR-API.md).
// uses a fake reply when VITE_USE_MOCK_MAR=true
export const createMedicationOrder = async (patientId, order) => {
  if (import.meta.env.VITE_USE_MOCK_MAR === "true") {
    return { ...order, medicationOrderId: Date.now() };
  }
  const response = await api.post(
    `/api/patients/${patientId}/medication-orders`,
    order,
  );
  return response.data;
};

// MAR: add administrations for a patient (contract: docs/MAR-API.md).
// uses a fake reply when VITE_USE_MOCK_MAR=true
export const createAdministration = async (patientId, orderId, body) => {
  if (import.meta.env.VITE_USE_MOCK_MAR === "true") {
    return { ...body, administrationId: Date.now() };
  }
  const response = await api.post(
    `/api/patients/${patientId}/medication-orders/${orderId}/administrations`,
    body,
  );
  return response.data;
};

// MAR: save the patient response for a given dose (contract: docs/MAR-API.md).
// uses a fake reply when VITE_USE_MOCK_MAR=true
export const saveResponse = async (patientId, orderId, administrationId, body) => {
  if (import.meta.env.VITE_USE_MOCK_MAR === "true") {
    return { administrationId, response: body };
  }
  const response = await api.put(
    `/api/patients/${patientId}/medication-orders/${orderId}/administrations/${administrationId}/response`,
    body,
  );
  return response.data;
};

// MAR: discontinue an order (contract: docs/MAR-API.md). Admin/Instructor only.
export const discontinueMedicationOrder = async (patientId, orderId, body) => {
  if (import.meta.env.VITE_USE_MOCK_MAR === "true") {
    return {
      medicationOrderId: orderId,
      ...body,
      discontinuedAt: new Date().toISOString(),
    };
  }
  const response = await api.post(
    `/api/patients/${patientId}/medication-orders/${orderId}/discontinue`,
    body,
  );
  return response.data;
};

export default api;
