'use strict';

const mongoose = require('mongoose');
mongoose.set('sanitizeFilter', true);

module.exports = {
  User: require('./User'),
  Organization: require('./Organization'),
  Category: require('./Category'),
  Opportunity: require('./Opportunity'),
  Application: require('./Application'),
  VolunteerHours: require('./VolunteerHours'),
  Notification: require('./Notification'),
  ActivityLog: require('./ActivityLog'),
  ContactMessage: require('./ContactMessage'),
};
