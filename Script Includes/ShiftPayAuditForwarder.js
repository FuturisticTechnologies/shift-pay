var ShiftPayAuditForwarder = Class.create();

/**
 * ShiftPayAuditForwarder
 * ======================
 * Sends shaped audit events to the security log platform (SP-225). Events are
 * shaped by ShiftPayAuditEvents first, so this class never sees a field it is not
 * allowed to send. The endpoint comes from x_1995110_shift_0.siem_endpoint, so
 * each environment points at its own collector.
 */
ShiftPayAuditForwarder.ENDPOINT_PROPERTY = 'x_1995110_shift_0.siem_endpoint';
ShiftPayAuditForwarder.BATCH_SIZE = 100;

ShiftPayAuditForwarder.prototype = {
  initialize: function (restFactory) {
    this.newRequest = restFactory || function () { return new sn_ws.RESTMessageV2(); };
  },

  // Returns { sent, failed } so the caller can tell a partial send from a full one.
  forward: function (rawEvents) {
    var endpoint = gs.getProperty(ShiftPayAuditForwarder.ENDPOINT_PROPERTY, '');
    if (!endpoint) throw new Error(ShiftPayAuditForwarder.ENDPOINT_PROPERTY + ' is not set');
    var shaped = rawEvents.map(function (raw) { return ShiftPayAuditEvents.toSiemEvent(raw); });
    var result = { sent: 0, failed: 0 };
    for (var i = 0; i < shaped.length; i += ShiftPayAuditForwarder.BATCH_SIZE) {
      var batch = shaped.slice(i, i + ShiftPayAuditForwarder.BATCH_SIZE);
      var request = this.newRequest();
      request.setEndpoint(endpoint);
      request.setHttpMethod('POST');
      request.setRequestHeader('Content-Type', 'application/json');
      request.setRequestBody(JSON.stringify({ events: batch }));
      var status = Number(request.execute().getStatusCode());
      if (status >= 200 && status < 300) result.sent += batch.length;
      else result.failed += batch.length;
    }
    return result;
  },

  type: 'ShiftPayAuditForwarder'
};
