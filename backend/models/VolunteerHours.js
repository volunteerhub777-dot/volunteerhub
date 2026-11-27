'use strict';

/**
 * VOLUNTEER HOURS  (collection: volunteerhours)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - One document per attendance record (application + day). Kept separate
 *    from Application because an application can have many daily records and
 *    hours are aggregated across volunteers/organizations/categories.
 *  - `opportunitySnapshot` EMBEDS a copy of {title, organizationName,
 *    categoryName}. Hours are a permanent historical record (a volunteer's
 *    certificate or CV): if the opportunity or organization is later deleted,
 *    the history must still be readable -> the one place where duplicating data
 *    is intentional ("snapshot pattern"). The `opportunity` reference may
 *    therefore dangle, by design.
 *  - UNIQUE { application, date }: a single record per application per day.
 *  - Only `present` and `late` records count towards totals; the sum is cached
 *    in User.totalHours by services/hoursService.js.
 *  - INDEX { volunteer, date }: serves the volunteer history timeline.
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const ATTENDANCE = ['present', 'absent', 'late', 'excused'];
const COUNTED = ['present', 'late'];

const volunteerHoursSchema = new Schema(
  {
    volunteer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    opportunity: { type: Schema.Types.ObjectId, ref: 'Opportunity' },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    application: { type: Schema.Types.ObjectId, ref: 'Application' },
    opportunitySnapshot: {
      title: { type: String, trim: true },
      organizationName: { type: String, trim: true },
      categoryName: { type: String, trim: true },
    },
    date: { type: Date, required: true },
    hours: { type: Number, required: true, min: 0, max: 24, default: 0 },
    attendanceStatus: { type: String, enum: ATTENDANCE, default: 'present' },
    notes: { type: String, trim: true, maxlength: 500 },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, id: false }
);

volunteerHoursSchema.index({ application: 1, date: 1 }, { unique: true, sparse: true });
volunteerHoursSchema.index({ volunteer: 1, date: -1 });
volunteerHoursSchema.index({ organization: 1, date: -1 });
volunteerHoursSchema.index({ opportunity: 1 });

const toJSON = { virtuals: true, versionKey: false };
volunteerHoursSchema.set('toJSON', toJSON);
volunteerHoursSchema.set('toObject', toJSON);

const VolunteerHours = mongoose.models.VolunteerHours || mongoose.model('VolunteerHours', volunteerHoursSchema);
VolunteerHours.ATTENDANCE = ATTENDANCE;
VolunteerHours.COUNTED = COUNTED;
module.exports = VolunteerHours;
