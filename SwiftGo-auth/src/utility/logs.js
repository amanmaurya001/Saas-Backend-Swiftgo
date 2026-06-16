export const log = {
  info: (event, data = {}) => {
    console.log(JSON.stringify({
      level: "INFO",
      service: "authorization",
      event,
      ...data,
      timestamp: new Date().toISOString()
    }));
  },

  warn: (event, data = {}) => {
    console.warn(JSON.stringify({
      level: "WARN",
      service: "authorization",
      event,
      ...data,
      timestamp: new Date().toISOString()
    }));
  },

  error: (event, data = {}) => {
    console.error(JSON.stringify({
      level: "ERROR",
      service: "authorization",
      event,
      ...data,
      timestamp: new Date().toISOString()
    }));
  }
};
