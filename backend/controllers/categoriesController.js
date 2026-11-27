'use strict';

const { Category, Opportunity, Organization } = require('../models');
const ApiError = require('../utils/ApiError');
const { pick } = require('../utils/helpers');
const { ok, created } = require('../utils/response');
const asyncHandler = require('../utils/asyncHandler');
const activity = require('../services/activityService');

const FIELDS = ['name', 'description', 'icon', 'color', 'isActive'];

async function openCountsByCategory() {
  const rows = await Opportunity.aggregate([
    { $match: { status: 'open', endDate: { $gte: new Date() } } },
    { $group: { _id: '$category', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** GET /api/categories - active categories with the number of open opportunities. */
exports.list = asyncHandler(async (req, res) => {
  const [cats, counts] = await Promise.all([Category.find({ isActive: true }).sort({ name: 1 }), openCountsByCategory()]);
  ok(res, cats.map((c) => ({ ...c.toJSON(), opportunityCount: counts.get(String(c._id)) || 0 })));
});

/** GET /api/admin/categories - all categories (incl. inactive) with counts. */
exports.adminList = asyncHandler(async (req, res) => {
  const [cats, open, all] = await Promise.all([
    Category.find().sort({ name: 1 }),
    openCountsByCategory(),
    Opportunity.aggregate([{ $group: { _id: '$category', n: { $sum: 1 } } }]),
  ]);
  const totals = new Map(all.map((r) => [String(r._id), r.n]));
  ok(
    res,
    cats.map((c) => ({
      ...c.toJSON(),
      opportunityCount: open.get(String(c._id)) || 0,
      totalOpportunities: totals.get(String(c._id)) || 0,
    }))
  );
});

/** POST /api/categories (admin) */
exports.create = asyncHandler(async (req, res) => {
  const cat = await Category.create(pick(req.body, FIELDS));
  await activity.log(req.user, 'category.created', 'Category', cat._id, `Category "${cat.name}" was created`);
  created(res, cat);
});

/** PUT /api/categories/:id (admin) */
exports.update = asyncHandler(async (req, res) => {
  const cat = await Category.findById(req.params.id);
  if (!cat) throw ApiError.notFound('Category not found');
  cat.set(pick(req.body, FIELDS));
  await cat.save();
  await activity.log(req.user, 'category.updated', 'Category', cat._id, `Category "${cat.name}" was updated`);
  ok(res, cat);
});

/** DELETE /api/categories/:id (admin) - refused while opportunities use it. */
exports.remove = asyncHandler(async (req, res) => {
  const cat = await Category.findById(req.params.id);
  if (!cat) throw ApiError.notFound('Category not found');
  const used = await Opportunity.countDocuments({ category: cat._id });
  if (used > 0) {
    throw ApiError.conflict(
      `This category is used by ${used} opportunit${used === 1 ? 'y' : 'ies'} and cannot be deleted. Deactivate it instead.`
    );
  }
  await Organization.updateMany({ focusAreas: cat._id }, { $pull: { focusAreas: cat._id } });
  await cat.deleteOne();
  await activity.log(req.user, 'category.deleted', 'Category', cat._id, `Category "${cat.name}" was deleted`);
  ok(res, { deleted: true });
});
