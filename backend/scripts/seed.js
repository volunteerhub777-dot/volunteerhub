'use strict';

/**
 * Seed script - `npm run seed`
 * Wipes and recreates ALL VolunteerHub collections with realistic demo data.
 * Dates are relative to "now" so the data is always fresh (upcoming events from
 * +3 to +60 days, a handful of completed ones in the past).
 *
 * Demo logins (only when SUPABASE_URL + SUPABASE_SECRET_KEY are configured; the
 * password is SEED_DEMO_PASSWORD from .env and is never printed):
 *   demo.volunteer@volunteerhub.test  demo.org@volunteerhub.test  demo.admin@volunteerhub.test
 * All other seeded users have supabaseId "seed-..." and cannot log in.
 */

const mongoose = require('mongoose');
const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { supabase, hasAdminApi } = require('../config/supabase');
const { User, Organization, Category, Opportunity, Application, VolunteerHours, Notification, ActivityLog, ContactMessage } = require('../models');
const { imageUrlFor } = require('./seed-images');
const { recomputeTotalHours } = require('../services/hoursService');
const slugify = require('../utils/slugify');
const { T } = require('../utils/helpers');

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const now = new Date();
const oid = () => new mongoose.Types.ObjectId();

// Deterministic pseudo-random numbers -> the same seed always gives the same story.
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260726);
const between = (lo, hi) => lo + rand() * (hi - lo);
const chance = (p) => rand() < p;
const pickOne = (arr) => arr[Math.floor(rand() * arr.length)];
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const startOfUtcDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const daysFromNow = (days, hour = 9) => {
  const d = new Date(now.getTime() + days * DAY);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
};
const ago = (days) => new Date(now.getTime() - days * DAY);

// ----------------------------------------------------------------------------------------------
// Static data
// ----------------------------------------------------------------------------------------------
const CATEGORIES = [
  { name: 'Environment', icon: '🌱', color: '#15803d', description: 'Protect nature through clean-ups, tree planting, recycling drives and conservation work.' },
  { name: 'Education', icon: '📚', color: '#175cd3', description: 'Tutoring, mentoring, literacy programmes and skills workshops for learners of all ages.' },
  { name: 'Health & Care', icon: '🩺', color: '#b42318', description: 'Health screenings, blood drives, first-aid training and support for patients and clinics.' },
  { name: 'Animal Welfare', icon: '🐾', color: '#b54708', description: 'Shelter care, rescue support and wildlife protection for animals in need.' },
  { name: 'Community Development', icon: '🏘️', color: '#7a5af8', description: 'Food pantries, youth programmes and neighbourhood projects that strengthen communities.' },
  { name: 'Elderly Support', icon: '🤝', color: '#0e9384', description: 'Companionship, tech help and everyday assistance for older members of the community.' },
  { name: 'Disaster Relief', icon: '🆘', color: '#c4320a', description: 'Emergency response, relief parcels and logistics support when communities need it most.' },
  { name: 'Arts & Culture', icon: '🎨', color: '#c11574', description: 'Murals, storytelling, heritage and creative workshops that bring people together.' },
];

const ADMIN = { key: 'admin', fullName: 'Demo Admin', email: 'demo.admin@volunteerhub.test', city: 'Amman', country: 'Jordan', bio: 'Platform administrator for VolunteerHub.' };

const ORGS = [
  {
    owner: { fullName: 'Omar Khalil', email: 'demo.org@volunteerhub.test', phone: '+962 79 555 0101' },
    name: 'Green Jordan Initiative', verification: 'verified', city: 'Amman', country: 'Jordan', address: '14 Rainbow Street, Jabal Amman',
    mission: 'Restoring Jordan\'s landscapes, one community at a time.',
    description: 'Green Jordan Initiative is a non-profit that organises tree planting, clean-ups and environmental education across Jordan. Since 2016 more than 9,000 volunteers have helped us plant over 60,000 native trees and clean 120 km of public land.',
    website: 'https://greenjordan.example.org', focus: ['environment', 'community-development'],
  },
  {
    owner: { fullName: 'Rania Saleh', email: 'rania.saleh@example.com', phone: '+962 79 555 0102' },
    name: 'Bright Futures Education Trust', verification: 'verified', city: 'Irbid', country: 'Jordan', address: 'University Street, Irbid',
    mission: 'Every child deserves a teacher who believes in them.',
    description: 'Bright Futures runs after-school reading programmes, STEM mentoring and community art projects in northern Jordan. Our volunteers work alongside certified teachers to help children catch up and build confidence.',
    website: 'https://brightfutures.example.org', focus: ['education', 'arts-culture'],
  },
  {
    owner: { fullName: 'Dr. Yusuf Nasser', email: 'yusuf.nasser@example.com', phone: '+962 79 555 0103' },
    name: 'Hands of Hope Medical Aid', verification: 'verified', city: 'Zarqa', country: 'Jordan', address: 'King Abdullah Street, Zarqa',
    mission: 'Bringing basic healthcare and emergency relief to families who need it.',
    description: 'Hands of Hope coordinates mobile health screenings, blood drives and seasonal relief distributions with local clinics and hospitals. Volunteers support doctors and nurses with registration, logistics and community outreach.',
    website: 'https://handsofhope.example.org', focus: ['health-care', 'disaster-relief', 'elderly-support'],
  },
  {
    owner: { fullName: 'Hala Mansour', email: 'hala.mansour@example.com', phone: '+962 79 555 0104' },
    name: 'Red Sea Marine Guardians', verification: 'pending', city: 'Aqaba', country: 'Jordan', address: 'South Beach Road, Aqaba',
    mission: 'Protecting the coral reefs and wildlife of the Gulf of Aqaba.',
    description: 'A young marine conservation group working with dive centres in Aqaba on reef clean-ups, turtle nesting watches and stray-animal care. We train every volunteer before their first field day.',
    website: 'https://redseaguardians.example.org', focus: ['environment', 'animal-welfare'],
  },
  {
    owner: { fullName: 'Karim Abdullah', email: 'karim.abdullah@example.com', phone: '+971 50 555 0105' },
    name: 'Gulf Community Builders', verification: 'verified', city: 'Dubai', country: 'UAE', address: 'Al Quoz Community Centre, Dubai',
    mission: 'Building a neighbourly city where nobody is left out.',
    description: 'Gulf Community Builders runs food pantries, elderly companionship visits and youth sports clubs across Dubai. We partner with residents\' associations and employers to turn good intentions into regular, reliable volunteering.',
    website: 'https://gulfbuilders.example.org', focus: ['community-development', 'elderly-support'],
  },
  {
    owner: { fullName: 'Sara Qasem', email: 'sara.qasem@example.com', phone: '+962 79 555 0106' },
    name: 'Open Hearts Online', verification: 'pending', city: 'Remote', country: 'Online', address: '',
    mission: 'Volunteering without borders - help from anywhere.',
    description: 'Open Hearts Online connects volunteers with remote tutoring, storytelling and mentoring opportunities for children and patients who cannot always leave home. All you need is a laptop, an internet connection and a kind heart.',
    website: 'https://openhearts.example.org', focus: ['education', 'arts-culture'],
  },
];

const VOLUNTEERS = [
  { fullName: 'Lina Haddad', email: 'demo.volunteer@volunteerhub.test', city: 'Amman', country: 'Jordan', skills: ['first aid', 'teaching', 'arabic', 'english'], interests: ['environment', 'education', 'health-care'], availability: 'weekends', phone: '+962 79 555 0201', bio: 'Nursing student who loves weekend clean-ups and teaching kids. Always up for a new challenge.', demo: true },
  { fullName: 'Yousef Al-Masri', email: 'yousef.almasri@example.com', city: 'Irbid', country: 'Jordan', skills: ['programming', 'mentoring', 'mathematics'], interests: ['education'], availability: 'evenings', phone: '+962 79 555 0202', bio: 'Software engineering graduate who enjoys explaining code and maths to teenagers.' },
  { fullName: 'Noor Barakat', email: 'noor.barakat@example.com', city: 'Zarqa', country: 'Jordan', skills: ['nursing', 'first aid', 'communication'], interests: ['health-care', 'elderly-support'], availability: 'weekdays', phone: '+962 79 555 0203', bio: 'Registered nurse volunteering on days off. Passionate about preventive care.' },
  { fullName: 'Tariq Mansour', email: 'tariq.mansour@example.com', city: 'Amman', country: 'Jordan', skills: ['driving', 'logistics', 'teamwork'], interests: ['disaster-relief', 'community-development'], availability: 'flexible', phone: '+962 79 555 0204', bio: 'Logistics coordinator with a van and a free schedule. Happy to carry heavy things.' },
  { fullName: 'Dana Khoury', email: 'dana.khoury@example.com', city: 'Dubai', country: 'UAE', skills: ['painting', 'creativity', 'storytelling'], interests: ['arts-culture', 'education'], availability: 'weekends', phone: '+971 50 555 0205', bio: 'Illustrator and part-time art teacher. I believe every wall is a canvas.' },
  { fullName: 'Hassan Odeh', email: 'hassan.odeh@example.com', city: 'Aqaba', country: 'Jordan', skills: ['diving', 'swimming', 'first aid'], interests: ['environment', 'animal-welfare'], availability: 'weekends', phone: '+962 79 555 0206', bio: 'PADI divemaster who has watched the reef change for ten years and wants to protect it.' },
  { fullName: 'Maya Sweis', email: 'maya.sweis@example.com', city: 'Amman', country: 'Jordan', skills: ['english', 'tutoring', 'communication'], interests: ['education'], availability: 'evenings', phone: '+962 79 555 0207', bio: 'English literature student offering evening tutoring and conversation practice.' },
  { fullName: 'Khaled Rimawi', email: 'khaled.rimawi@example.com', city: 'Dubai', country: 'UAE', skills: ['sports', 'coaching', 'teamwork'], interests: ['community-development'], availability: 'evenings', phone: '+971 50 555 0208', bio: 'Former semi-pro footballer who now coaches kids in my neighbourhood.' },
  { fullName: 'Salma Jaber', email: 'salma.jaber@example.com', city: 'Irbid', country: 'Jordan', skills: ['gardening', 'planting', 'outdoor work'], interests: ['environment'], availability: 'weekends', phone: '+962 79 555 0209', bio: 'Agriculture student and balcony-garden enthusiast. Give me a shovel and I am happy.' },
  { fullName: 'Rami Nasrallah', email: 'rami.nasrallah@example.com', city: 'Amman', country: 'Jordan', skills: ['computers', 'patience', 'english'], interests: ['elderly-support', 'education'], availability: 'flexible', phone: '+962 79 555 0210', bio: 'IT support specialist who enjoys helping grandparents video-call their grandchildren.' },
  { fullName: 'Farah Daoud', email: 'farah.daoud@example.com', city: 'Dubai', country: 'UAE', skills: ['empathy', 'organization', 'arabic'], interests: ['elderly-support', 'community-development'], availability: 'weekdays', phone: '+971 50 555 0211', bio: 'HR professional who spends her free mornings visiting neighbours and organising pantry shelves.' },
  { fullName: 'Omar Tahan', email: 'omar.tahan@example.com', city: 'Zarqa', country: 'Jordan', skills: ['animal care', 'patience', 'observation'], interests: ['animal-welfare', 'environment'], availability: 'flexible', phone: '+962 79 555 0212', bio: 'Veterinary assistant by day, stray-cat feeder by night.' },
];

// [orgIndex, categorySlug, title, description, location, startOffsetDays, lengthDays, hoursPerDay, volunteersNeeded, skills, options]
const OPPORTUNITIES = [
  [0, 'environment', 'Ajloun Forest Tree Planting Weekend', 'Join us in the hills of Ajloun to plant 2,000 native oak and pistachio saplings. Transport from Amman, tools, lunch and a short briefing on forest ecology are provided. Suitable for all fitness levels.', { city: 'Ajloun', country: 'Jordan', address: 'Ajloun Forest Reserve main gate' }, 10, 2, 6, 40, ['teamwork', 'planting', 'outdoor work'], { featured: true }],
  [0, 'environment', 'Amman Neighbourhood Clean-Up Drive', 'A morning of litter picking and recycling sorting in the neighbourhoods around Jabal Amman. Gloves, bags and refreshments are provided; bring water and good shoes.', { city: 'Amman', country: 'Jordan', address: 'Meeting point: Rainbow Street roundabout' }, 4, 1, 4, 60, ['teamwork', 'logistics']],
  [0, 'environment', 'Rooftop Garden Workshop Assistants', 'Help us run a hands-on workshop teaching families how to grow vegetables on rooftops and balconies. You will prepare planters, guide small groups and answer beginner questions.', { city: 'Amman', country: 'Jordan', address: 'Green Jordan Initiative Hub, Abdoun' }, 22, 1, 5, 12, ['gardening', 'communication']],
  [0, 'environment', 'Dead Sea Shoreline Cleanup', 'A full-day shoreline cleanup along the northern Dead Sea public beach, collecting and sorting more than a tonne of waste for recycling.', { city: 'Sweimeh', country: 'Jordan', address: 'Dead Sea public beach' }, -35, 1, 6, 30, ['teamwork', 'outdoor work'], { status: 'completed' }],
  [0, 'environment', 'Spring Seedling Distribution Day', 'We handed out 3,000 seedlings to families and schools. Volunteers helped with registration, packing and planting advice at our Amman stand.', { city: 'Amman', country: 'Jordan', address: 'Green Jordan Initiative Hub, Abdoun' }, -50, 1, 5, 20, ['communication', 'gardening'], { status: 'completed' }],
  [1, 'education', 'After-School Reading Buddies', 'Spend two afternoons a week reading with primary-school children who are building their confidence. Training and reading materials are provided, and no teaching experience is required, just patience and a love of stories.', { city: 'Irbid', country: 'Jordan', address: 'Al-Hurriya Primary School, Irbid' }, 6, 28, 2, 15, ['arabic', 'patience', 'teaching'], { featured: true }],
  [1, 'education', 'English Conversation Club Facilitators', 'Lead relaxed small-group conversation sessions for teenagers who want to improve their spoken English. Topics and activity cards are prepared for you.', { city: 'Irbid', country: 'Jordan', address: 'Bright Futures Learning Centre' }, 9, 30, 2, 10, ['english', 'communication']],
  [1, 'education', 'STEM Saturday Mentors', 'Mentor middle-school students through robotics, coding and science experiments in a one-day hands-on festival. We are looking for students and professionals in engineering, computing or science.', { city: 'Irbid', country: 'Jordan', address: 'Jordan University of Science and Technology, Lab Building' }, 15, 1, 6, 14, ['programming', 'mentoring', 'science']],
  [1, 'education', 'Back-to-School Supplies Packing', 'We packed 1,200 school bags with notebooks, pens and uniforms for children from low-income families ahead of the new school year.', { city: 'Irbid', country: 'Jordan', address: 'Bright Futures Warehouse' }, -28, 2, 5, 25, ['organization', 'teamwork'], { status: 'completed' }],
  [1, 'education', 'Digital Literacy for Adults (Online)', 'Teach adults the basics of email, online banking safety and video calls over live video sessions. Slides and a facilitator guide are provided.', { type: 'remote', city: 'Remote', country: 'Online' }, 12, 40, 2, 8, ['computers', 'teaching', 'patience']],
  [2, 'health-care', 'Community Health Screening Day', 'Support our medical team at a free community screening for blood pressure, glucose and BMI. Volunteers register patients, guide them between stations and help distribute health leaflets.', { city: 'Zarqa', country: 'Jordan', address: 'Zarqa Community Health Centre' }, 8, 1, 7, 20, ['first aid', 'communication', 'nursing'], { featured: true }],
  [2, 'health-care', 'Blood Donation Drive Volunteers', 'Help run a city-centre blood donation drive: welcome donors, manage queues and keep the refreshment area stocked. Only a few places are available because the team is small.', { city: 'Zarqa', country: 'Jordan', address: 'Zarqa Governmental Hospital forecourt' }, 18, 1, 8, 3, ['communication', 'organization'], { full: true }],
  [2, 'disaster-relief', 'Winter Relief Parcels Distribution', 'Pack and deliver winter relief parcels (blankets, heaters and food) to families in the outskirts of Zarqa. A driving licence is a plus, but there are also packing roles.', { city: 'Zarqa', country: 'Jordan', address: 'Hands of Hope Warehouse, Industrial Area' }, 30, 3, 6, 35, ['logistics', 'driving', 'teamwork']],
  [2, 'health-care', 'First Aid Awareness Campaign', 'Volunteers helped our paramedics teach basic first aid (CPR, bleeding control, choking) to 400 residents in a pop-up community event.', { city: 'Zarqa', country: 'Jordan', address: 'Zarqa City Park' }, -18, 1, 5, 15, ['first aid', 'communication'], { status: 'completed' }],
  [2, 'health-care', 'Medical Supply Sorting Day', 'Sort and label donated medical supplies before they are shipped to partner clinics. Registration for this day has now closed.', { city: 'Zarqa', country: 'Jordan', address: 'Hands of Hope Warehouse, Industrial Area' }, 14, 1, 4, 10, ['organization', 'attention to detail'], { status: 'closed' }],
  [3, 'environment', 'Coral Reef Cleanup Dive Support', 'Support certified divers as they remove fishing line and debris from the reef. Surface volunteers help with boat logistics, waste sorting and safety watch. Basic swimming ability is required.', { city: 'Aqaba', country: 'Jordan', address: 'Aqaba Marine Park jetty' }, 25, 2, 6, 12, ['swimming', 'diving', 'first aid']],
  [3, 'animal-welfare', 'Beach Turtle Nesting Watch', 'Join small evening patrols along protected beaches to observe nesting turtles and record data without disturbing them. Training is given on the first evening.', { city: 'Aqaba', country: 'Jordan', address: 'South Beach, Aqaba' }, 40, 5, 4, 10, ['patience', 'observation']],
  [3, 'animal-welfare', 'Stray Animal Shelter Care Days', 'Help feed, walk and socialise rescued dogs and cats at our partner shelter. You will also help prepare adoption-day materials.', { city: 'Aqaba', country: 'Jordan', address: 'Aqaba Animal Shelter' }, 16, 2, 5, 12, ['animal care', 'patience']],
  [4, 'elderly-support', 'Weekend Elderly Companionship Visits', 'Spend a few hours each weekend chatting, playing cards and walking with older residents at local care homes. We match you with the same resident each week so friendships can grow.', { city: 'Dubai', country: 'UAE', address: 'Al Quoz Community Centre' }, 5, 30, 3, 20, ['empathy', 'communication', 'arabic']],
  [4, 'community-development', 'Community Food Pantry Sorting', 'Sort donations, pack weekly food boxes and welcome families at our pantry. A relaxed, social way to give back with friends or colleagues.', { city: 'Dubai', country: 'UAE', address: 'Al Quoz Community Centre' }, 7, 1, 4, 25, ['organization', 'teamwork']],
  [4, 'community-development', 'Youth Football Coaching Assistants', 'Assist qualified coaches at weekly football sessions for 8 to 14 year olds. You will help set up drills, referee small games and keep kids motivated.', { city: 'Dubai', country: 'UAE', address: 'Al Quoz Sports Field' }, 20, 28, 2, 8, ['sports', 'coaching', 'teamwork']],
  [4, 'elderly-support', 'Senior Tech Help Desk', 'Run a friendly help desk teaching seniors to use smartphones, video calls and online services. Patience and clear explanations matter more than technical depth.', { city: 'Dubai', country: 'UAE', address: 'Dubai Central Library, Level 2' }, 35, 2, 4, 10, ['computers', 'patience', 'english']],
  [4, 'community-development', 'Ramadan Food Basket Packing', 'We packed and delivered 2,500 Ramadan food baskets to families across Dubai with the help of dozens of volunteers.', { city: 'Dubai', country: 'UAE', address: 'Gulf Community Builders Warehouse' }, -40, 2, 5, 40, ['logistics', 'teamwork'], { status: 'completed' }],
  [5, 'education', 'Online Homework Help Tutors', 'Tutor school students in maths, English or science through short one-to-one video sessions on a flexible schedule. We provide a safe tutoring platform and a handbook.', { type: 'remote', city: 'Remote', country: 'Online' }, 3, 45, 2, 30, ['tutoring', 'mathematics', 'english'], { featured: true }],
  [5, 'arts-culture', 'Virtual Storytelling for Hospital Kids', 'Read stories aloud over video to children in hospital wards. Bring your most dramatic voices and your favourite picture books.', { type: 'remote', city: 'Remote', country: 'Online' }, 11, 21, 2, 10, ['storytelling', 'creativity']],
  [1, 'arts-culture', 'Community Mural Painting Project', 'Help paint a 30 metre mural about Irbid\'s heritage with local artists and schoolchildren. Sketching, painting and colour-mixing roles are available; all materials are provided.', { city: 'Irbid', country: 'Jordan', address: 'Wasfi Al-Tal Street retaining wall' }, 28, 3, 6, 18, ['painting', 'creativity'], { featured: true }],
];

// Checklist shown on the opportunity page ("Requirements"), keyed by the start of each title.
const REQUIREMENTS = {
  'Ajloun Forest': ['Sturdy closed shoes and weather-appropriate clothing', 'Bring a refillable water bottle', 'Be at the Amman meeting point by 6:30 am', 'Be ready for a full day of light physical work'],
  'Amman Neighbourhood': ['Wear comfortable clothes and closed shoes', 'Bring water and sun protection', 'Gloves and bags are provided', 'Be ready to work in small teams'],
  'Rooftop Garden': ['Comfortable clothes that can get dirty', 'Interest in urban gardening', 'Friendly with beginners and families'],
  'Dead Sea': ['Sun hat, sunscreen and plenty of water', 'Closed shoes that can get wet', 'Be ready for a full day outdoors'],
  'Spring Seedling': ['Friendly and happy to talk with families', 'Comfortable standing for several hours'],
  'After-School Reading': ['Complete the short volunteer training', 'Patience and a love of stories', 'Commit to two afternoons a week', 'A valid ID for the school security check'],
  'English Conversation': ['Comfortable speaking English fluently', 'Aged 18 or over', 'Happy to follow the prepared activity cards'],
  'STEM Saturday': ['Background in coding, engineering or science', 'Enjoy explaining ideas to teenagers', 'Aged 18 or over'],
  'Back-to-School': ['Comfortable lifting light boxes', 'Attention to detail while packing'],
  'Digital Literacy': ['A laptop with a webcam and a stable internet connection', 'Patience and clear explanations', 'Basic comfort with video calls'],
  'Community Health': ['Aged 18 or over', 'Respectful with patient information (a short briefing is provided)', 'Comfortable shoes: you will be on your feet', 'Medical students and nurses are especially welcome'],
  'Blood Donation': ['Friendly, calm and good with queues', 'Arrive 30 minutes before the drive starts'],
  'Winter Relief': ['Comfortable lifting heavy boxes', 'A driving licence is a plus but not required', 'Warm clothing for outdoor loading'],
  'First Aid Awareness': ['Basic first aid knowledge helps but is not required', 'Comfortable speaking to groups'],
  'Medical Supply': ['Attention to detail when labelling', 'Gloves are provided'],
  'Coral Reef': ['Confident swimmer', 'Certified diver preferred for in-water roles', 'Bring sun protection and a towel', 'Follow all marine-park safety instructions'],
  'Beach Turtle': ['Be ready for evening patrols', 'Keep lights and noise low near nests', 'Closed shoes and warm clothing'],
  'Stray Animal': ['Comfortable around dogs and cats', 'Closed shoes and clothes that can get dirty', 'Aged 16 or over'],
  'Weekend Elderly': ['Patience, kindness and good listening', 'Commit to the same resident each week', 'A short background check is required'],
  'Community Food': ['Comfortable lifting boxes', 'Closed shoes', 'Friendly and respectful with families'],
  'Youth Football': ['Enjoy working with children aged 8 to 14', 'Sportswear and trainers', 'A short safeguarding briefing is provided'],
  'Senior Tech': ['Clear and patient explanations', 'Comfortable with smartphones and video calls'],
  'Ramadan Food': ['Comfortable lifting boxes', 'Friendly and respectful with families'],
  'Online Homework': ['A laptop with a webcam and a quiet space', 'Strong in at least one school subject', 'Commit to at least one session a week'],
  'Virtual Storytelling': ['A device with a camera and a quiet space', 'An expressive reading voice', 'Child-friendly books or our reading list'],
  'Community Mural': ['Clothes that can get paint on them', 'No painting experience needed', 'Comfortable working outdoors'],
};
const requirementsFor = (title) => {
  const key = Object.keys(REQUIREMENTS).find((k) => title.startsWith(k));
  return key ? REQUIREMENTS[key] : [];
};

// Sample inbox for the admin "Messages" section.
const CONTACT_MESSAGES = [
  { name: 'Layla Hamdan', email: 'layla.hamdan@example.com', subject: 'Can my school group volunteer together?', message: 'Hello! I teach a class of 25 sixteen-year-olds and we would love to join a clean-up together. Is there a way to book a whole group on one opportunity?', status: 'new', daysAgo: 0.4 },
  { name: 'Mahmoud Zayed', email: 'mahmoud.zayed@example.com', subject: 'Question about verification', message: 'We registered our small charity last week and the status still says pending. How long does verification usually take and do you need extra documents from us?', status: 'new', daysAgo: 1.2 },
  { name: 'Sophie Laurent', email: 'sophie.laurent@example.com', subject: 'Volunteer certificate request', message: 'I completed 30 hours with Green Jordan Initiative this spring. Is it possible to get a certificate of my hours for my university application?', status: 'read', daysAgo: 3.5 },
  { name: 'Ibrahim Saleh', email: 'ibrahim.saleh@example.com', subject: 'Thank you!', message: 'Just wanted to say thank you. I found the elderly companionship programme through VolunteerHub and it has been the highlight of my weekends.', status: 'archived', daysAgo: 9 },
];

const DEMO_ACCOUNTS = [
  { key: 'volunteer', email: 'demo.volunteer@volunteerhub.test', fullName: 'Lina Haddad', account_type: 'volunteer' },
  { key: 'org', email: 'demo.org@volunteerhub.test', fullName: 'Omar Khalil', account_type: 'organization', organization_name: 'Green Jordan Initiative', organization_city: 'Amman', organization_country: 'Jordan' },
  { key: 'admin', email: 'demo.admin@volunteerhub.test', fullName: 'Demo Admin', account_type: 'volunteer' },
];

// ----------------------------------------------------------------------------------------------
// Supabase demo accounts (optional)
// ----------------------------------------------------------------------------------------------
async function findAuthUserByEmail(email) {
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = (data.users || []).find((u) => (u.email || '').toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (!data.users || data.users.length < 200) return null;
  }
  return null;
}

async function ensureDemoAuthUsers() {
  const ids = {};
  if (!hasAdminApi || !env.seedDemoPassword) {
    console.log('[seed] Supabase secret key (or SEED_DEMO_PASSWORD) not set -> skipping demo auth accounts. Seeded users cannot log in.');
    return ids;
  }
  for (const demo of DEMO_ACCOUNTS) {
    try {
      const { key, email, ...meta } = demo;
      const user_metadata = { full_name: meta.fullName, account_type: meta.account_type };
      if (meta.organization_name) {
        Object.assign(user_metadata, {
          organization_name: meta.organization_name,
          organization_city: meta.organization_city,
          organization_country: meta.organization_country,
        });
      }
      let authUser;
      const { data, error } = await supabase.auth.admin.createUser({
        email,
        password: env.seedDemoPassword,
        email_confirm: true,
        user_metadata,
      });
      if (error) {
        if (/already|registered|exists/i.test(`${error.code || ''} ${error.message || ''}`)) {
          authUser = await findAuthUserByEmail(email);
          if (!authUser) throw new Error('user exists but could not be found');
          const { error: updErr } = await supabase.auth.admin.updateUserById(authUser.id, { password: env.seedDemoPassword, email_confirm: true, user_metadata });
          if (updErr) throw new Error(`could not reset password: ${updErr.message}`);
          console.log(`[seed] reused existing Supabase user ${email}`);
        } else {
          throw error;
        }
      } else {
        authUser = data.user;
        console.log(`[seed] created Supabase user ${email}`);
      }
      ids[key] = authUser.id;
    } catch (err) {
      console.warn(`[seed] WARNING: could not set up Supabase demo user ${demo.email}: ${err.message}`);
    }
  }
  return ids;
}

// ----------------------------------------------------------------------------------------------
// Main
// ----------------------------------------------------------------------------------------------
async function main() {
  await connectDB();
  console.log('[seed] wiping collections...');
  const models = [User, Organization, Category, Opportunity, Application, VolunteerHours, Notification, ActivityLog, ContactMessage];
  for (const M of models) await M.deleteMany({});
  for (const M of models) await M.syncIndexes();

  const authIds = await ensureDemoAuthUsers();

  // --- Categories ---------------------------------------------------------------------------
  const categories = await Category.insertMany(CATEGORIES.map((c) => ({ ...c, createdAt: ago(170) })));
  const catBySlug = new Map(categories.map((c) => [c.slug, c]));

  // --- Users ----------------------------------------------------------------------------------
  const userDocs = [];
  const adminId = oid();
  userDocs.push({
    _id: adminId,
    supabaseId: authIds.admin || 'seed-admin',
    email: ADMIN.email,
    fullName: ADMIN.fullName,
    role: 'admin',
    bio: ADMIN.bio,
    location: { city: ADMIN.city, country: ADMIN.country },
    createdAt: ago(175),
    lastLoginAt: ago(1),
  });

  const orgIds = ORGS.map(() => oid());
  const ownerIds = ORGS.map(() => oid());
  ORGS.forEach((o, i) => {
    userDocs.push({
      _id: ownerIds[i],
      supabaseId: i === 0 && authIds.org ? authIds.org : `seed-${slugify(o.owner.fullName)}`,
      email: o.owner.email,
      fullName: o.owner.fullName,
      role: 'organization',
      phone: o.owner.phone,
      location: { city: o.city, country: o.country },
      organization: orgIds[i],
      createdAt: ago(Math.round(between(120, 165))),
      lastLoginAt: ago(Math.round(between(0, 6))),
    });
  });

  const volunteerIds = VOLUNTEERS.map(() => oid());
  VOLUNTEERS.forEach((v, i) => {
    userDocs.push({
      _id: volunteerIds[i],
      supabaseId: v.demo && authIds.volunteer ? authIds.volunteer : `seed-${slugify(v.fullName)}`,
      email: v.email,
      fullName: v.fullName,
      role: 'volunteer',
      phone: v.phone,
      bio: v.bio,
      location: { city: v.city, country: v.country },
      skills: v.skills,
      interests: v.interests,
      availability: v.availability,
      createdAt: v.demo ? ago(140) : ago(Math.round(between(8, 150))),
      lastLoginAt: ago(Math.round(between(0, 20))),
    });
  });
  await User.insertMany(userDocs);

  // --- Organizations ----------------------------------------------------------------------------
  await Organization.insertMany(
    ORGS.map((o, i) => ({
      _id: orgIds[i],
      owner: ownerIds[i],
      name: o.name,
      description: o.description,
      mission: o.mission,
      website: o.website,
      focusAreas: o.focus.map((s) => catBySlug.get(s)._id),
      contact: { email: o.owner.email.replace('demo.org@volunteerhub.test', 'hello@greenjordan.example.org'), phone: o.owner.phone, website: o.website },
      location: { address: o.address, city: o.city, country: o.country },
      verificationStatus: o.verification,
      createdAt: userDocs.find((u) => String(u._id) === String(ownerIds[i])).createdAt,
    }))
  );

  // --- Opportunities -----------------------------------------------------------------------------
  const catCounter = {};
  const oppDocs = OPPORTUNITIES.map(([orgIdx, catSlug, title, description, loc, startOffset, lengthDays, hoursPerDay, needed, skills, opts = {}]) => {
    const startDate = daysFromNow(startOffset, 9);
    const endDate = new Date(startDate.getTime() + (lengthDays - 1) * DAY + hoursPerDay * HOUR);
    const createdAt = new Date(Math.min(startDate.getTime() - between(8, 30) * DAY, now.getTime() - DAY));
    const status = opts.status || 'open';
    return {
      _id: oid(),
      title,
      description,
      category: catBySlug.get(catSlug)._id,
      organization: orgIds[orgIdx],
      createdBy: ownerIds[orgIdx],
      location: { type: loc.type || 'onsite', address: loc.address, city: loc.city, country: loc.country },
      startDate,
      endDate,
      durationHours: hoursPerDay,
      applicationDeadline: status === 'completed' ? undefined : new Date(startDate.getTime() - (startOffset > 7 ? 2 : 1) * DAY),
      requiredSkills: skills,
      requirements: requirementsFor(title),
      imageUrl: imageUrlFor(catSlug, (catCounter[catSlug] = (catCounter[catSlug] || 0) + 1) - 1),
      volunteersNeeded: needed,
      acceptedCount: 0,
      status,
      isFeatured: Boolean(opts.featured),
      createdAt,
      _meta: { full: Boolean(opts.full), lengthDays, hoursPerDay, startOffset },
    };
  });
  await Opportunity.insertMany(oppDocs);
  const oppByTitle = (t) => oppDocs.find((o) => o.title.startsWith(t));

  // --- Applications ---------------------------------------------------------------------------------
  const apps = []; // working objects
  const used = new Set();
  const accepted = new Map(); // oppId -> count

  const addApp = (vIdx, opp, wantedStatus, { wasAccepted = false } = {}) => {
    const key = `${vIdx}:${opp._id}`;
    if (used.has(key)) return null;
    let status = wantedStatus;
    const taken = accepted.get(String(opp._id)) || 0;
    if (status === 'accepted' && taken >= opp.volunteersNeeded) status = 'pending';
    if (status === 'pending' && opp.status === 'completed') status = 'rejected';
    used.add(key);
    if (status === 'accepted') accepted.set(String(opp._id), taken + 1);

    const orgIdx = orgIds.findIndex((id) => String(id) === String(opp.organization));
    const lo = new Date(opp.createdAt.getTime() + 6 * HOUR);
    const hi = new Date(Math.min(now.getTime() - 3 * HOUR, opp.startDate.getTime() - 12 * HOUR));
    const appliedAt = hi > lo ? new Date(lo.getTime() + rand() * (hi.getTime() - lo.getTime())) : lo;
    const clampNow = (d) => (d > now ? new Date(now.getTime() - HOUR) : d);
    const decidedAt = status === 'pending' ? undefined : clampNow(new Date(appliedAt.getTime() + between(0.4, 3) * DAY));

    const history = [{ status: 'pending', changedAt: appliedAt, changedBy: volunteerIds[vIdx], note: 'Application submitted' }];
    if (status === 'accepted') {
      history.push({ status: 'accepted', changedAt: decidedAt, changedBy: ownerIds[orgIdx], note: 'Welcome aboard! We look forward to meeting you.' });
    } else if (status === 'rejected') {
      history.push({ status: 'rejected', changedAt: decidedAt, changedBy: ownerIds[orgIdx], note: 'Thank you for applying. We had many applicants with a closer skills match this time.' });
    } else if (status === 'cancelled') {
      if (wasAccepted) {
        const accAt = clampNow(new Date(appliedAt.getTime() + 0.5 * DAY));
        history.push({ status: 'accepted', changedAt: accAt, changedBy: ownerIds[orgIdx], note: 'Accepted' });
        history.push({ status: 'cancelled', changedAt: clampNow(new Date(accAt.getTime() + 1.5 * DAY)), changedBy: volunteerIds[vIdx], note: 'Cancelled by volunteer' });
      } else {
        history.push({ status: 'cancelled', changedAt: decidedAt, changedBy: volunteerIds[vIdx], note: 'Cancelled by volunteer' });
      }
    }
    const messages = [
      'I would love to help and can commit to the full schedule.',
      'This matches my skills well. Looking forward to contributing!',
      'I have volunteered with similar projects before and am keen to join.',
      'Happy to help wherever I am needed.',
      '',
    ];
    const app = {
      _id: oid(),
      volunteer: volunteerIds[vIdx],
      opportunity: opp._id,
      organization: opp.organization,
      message: pickOne(messages) || undefined,
      status,
      statusHistory: history,
      appliedAt,
      decidedAt,
      reminderSent: false,
      createdAt: appliedAt,
    };
    apps.push(app);
    return app;
  };

  // Demo volunteer (index 0): a rich, varied history.
  const demo = [
    ['Dead Sea Shoreline', 'accepted'], ['Spring Seedling', 'accepted'], ['Back-to-School', 'accepted'], ['First Aid Awareness', 'accepted'],
    ['Ajloun Forest', 'accepted'], ['After-School Reading', 'accepted'], ['Community Health Screening', 'pending'],
    ['Amman Neighbourhood', 'rejected'], ['Weekend Elderly', 'cancelled'], ['Online Homework', 'pending'],
  ];
  for (const [title, status] of demo) addApp(0, oppByTitle(title), status, { wasAccepted: status === 'cancelled' });

  // The "full" opportunity: exactly 3 accepted, plus other applicants who missed out.
  const fullOpp = oppDocs.find((o) => o._meta.full);
  [2, 1, 4].forEach((v) => addApp(v, fullOpp, 'accepted'));
  addApp(9, fullOpp, 'rejected');

  // Random applications for the remaining volunteers (about 3 each).
  const allOpps = oppDocs.filter((o) => !o._meta.full);
  const slugOf = (opp) => categories.find((c) => String(c._id) === String(opp.category)).slug;
  for (let v = 1; v < VOLUNTEERS.length; v += 1) {
    const interests = new Set(VOLUNTEERS[v].interests);
    const weighted = shuffle(allOpps).sort((a, b) => (interests.has(slugOf(b)) ? 1 : 0) - (interests.has(slugOf(a)) ? 1 : 0) + (rand() - 0.5) * 1.2);
    const count = v % 3 === 0 ? 3 : 2;
    let made = 0;
    for (const opp of weighted) {
      if (made >= count) break;
      let status;
      if (opp.status === 'completed') status = chance(0.88) ? 'accepted' : 'rejected';
      else if (opp.status === 'closed') status = pickOne(['accepted', 'accepted', 'pending', 'rejected']);
      else {
        const r = rand();
        status = r < 0.45 ? 'pending' : r < 0.82 ? 'accepted' : r < 0.92 ? 'rejected' : 'cancelled';
      }
      if (addApp(v, opp, status, { wasAccepted: status === 'cancelled' && chance(0.5) })) made += 1;
    }
  }
  // Completed events should have a believable crowd (>= 4 accepted volunteers) so history/hours look real.
  for (const opp of oppDocs.filter((o) => o.status === 'completed')) {
    let have = apps.filter((a) => String(a.opportunity) === String(opp._id) && a.status === 'accepted').length;
    const candidates = shuffle(VOLUNTEERS.map((_, i) => i).filter((i) => i > 0))
      .sort((a, b) => (VOLUNTEERS[b].interests.includes(slugOf(opp)) ? 1 : 0) - (VOLUNTEERS[a].interests.includes(slugOf(opp)) ? 1 : 0));
    for (const i of candidates) {
      if (have >= 4) break;
      if (addApp(i, opp, 'accepted')) have += 1;
    }
  }
  await Application.insertMany(apps);

  // acceptedCount must equal the number of accepted applications
  for (const opp of oppDocs) {
    const n = accepted.get(String(opp._id)) || 0;
    if (n) await Opportunity.updateOne({ _id: opp._id }, { $set: { acceptedCount: n } });
  }

  // --- Volunteer hours (past opportunities, accepted applications) -------------------------------------
  const hourDocs = [];
  for (const app of apps.filter((a) => a.status === 'accepted')) {
    const opp = oppDocs.find((o) => String(o._id) === String(app.opportunity));
    if (opp.status !== 'completed') continue;
    const orgIdx = orgIds.findIndex((id) => String(id) === String(opp.organization));
    const days = Math.min(opp._meta.lengthDays, 3);
    for (let d = 0; d < days; d += 1) {
      const date = startOfUtcDay(new Date(opp.startDate.getTime() + d * DAY));
      const r = rand();
      const attendanceStatus = r < 0.84 ? 'present' : r < 0.92 ? 'late' : r < 0.96 ? 'absent' : 'excused';
      const base = opp._meta.hoursPerDay;
      const hours = attendanceStatus === 'present' ? base : attendanceStatus === 'late' ? Math.max(0.5, base - 1) : 0;
      hourDocs.push({
        volunteer: app.volunteer,
        opportunity: opp._id,
        organization: opp.organization,
        application: app._id,
        opportunitySnapshot: {
          title: opp.title,
          organizationName: ORGS[orgIdx].name,
          categoryName: categories.find((c) => String(c._id) === String(opp.category)).name,
        },
        date,
        hours,
        attendanceStatus,
        notes: attendanceStatus === 'late' ? 'Arrived after the briefing.' : attendanceStatus === 'present' && chance(0.25) ? 'Great energy and teamwork!' : undefined,
        recordedBy: ownerIds[orgIdx],
        createdAt: new Date(Math.min(now.getTime() - HOUR, opp.endDate.getTime() + DAY)),
      });
    }
  }
  await VolunteerHours.insertMany(hourDocs);
  for (const id of volunteerIds) await recomputeTotalHours(id);

  // --- Notifications -------------------------------------------------------------------------------------
  const notifs = [];
  const note = (user, title, message, type, link, daysAgo, isRead) =>
    notifs.push({ user, title, message, type, link, isRead, readAt: isRead ? ago(daysAgo - 0.1) : undefined, createdAt: ago(daysAgo) });
  const lina = volunteerIds[0];
  note(lina, 'Welcome to VolunteerHub!', 'Your account is ready. Browse opportunities and start making a difference.', 'system', '/opportunities.html', 140, true);
  note(lina, 'Application accepted', `Good news! Your application for "${oppByTitle('Ajloun Forest').title}" was accepted.`, 'application_status', `/opportunity-details.html?id=${oppByTitle('Ajloun Forest')._id}`, 5, false);
  note(lina, 'Application accepted', `Good news! Your application for "${oppByTitle('After-School Reading').title}" was accepted.`, 'application_status', `/opportunity-details.html?id=${oppByTitle('After-School Reading')._id}`, 3, false);
  note(lina, 'Volunteer hours recorded', `6 hour(s) (present) were recorded for "${oppByTitle('Dead Sea Shoreline').title}".`, 'system', '/volunteer-dashboard.html', 34, true);
  note(lina, 'Announcement', 'Please bring a refillable water bottle and wear sturdy shoes to the planting weekend. Transport leaves at 7:00.', 'announcement', `/opportunity-details.html?id=${oppByTitle('Ajloun Forest')._id}`, 1, false);
  note(lina, 'Application update', `Your application for "${oppByTitle('Amman Neighbourhood').title}" was not accepted this time.`, 'application_status', '/my-applications.html', 2, true);

  const demoOrgOwner = ownerIds[0];
  for (const a of apps.filter((x) => String(x.organization) === String(orgIds[0]) && x.status === 'pending').slice(0, 4)) {
    const v = VOLUNTEERS[volunteerIds.findIndex((id) => String(id) === String(a.volunteer))];
    const o = oppDocs.find((x) => String(x._id) === String(a.opportunity));
    note(demoOrgOwner, 'New application received', `${v.fullName} applied to "${o.title}".`, 'application_status', `/manage-applications.html?opportunity=${o._id}`, Math.max(0.2, (now - a.appliedAt) / DAY), chance(0.4));
  }
  note(demoOrgOwner, 'Organization verification update', 'Your organization "Green Jordan Initiative" has been verified.', 'system', '/organization-profile.html', 100, true);
  note(ownerIds[3], 'Organization verification update', 'Your organization "Red Sea Marine Guardians" is awaiting review by an administrator.', 'system', '/organization-profile.html', 4, false);
  note(adminId, 'New organization awaiting review', 'Red Sea Marine Guardians and Open Hearts Online are waiting for verification.', 'system', '/admin-dashboard.html', 2, false);
  for (const idx of [1, 2, 4, 6]) {
    const accepted1 = apps.find((a) => String(a.volunteer) === String(volunteerIds[idx]) && a.status === 'accepted');
    if (!accepted1) continue;
    const o = oppDocs.find((x) => String(x._id) === String(accepted1.opportunity));
    note(volunteerIds[idx], 'Application accepted', `Good news! Your application for "${o.title}" was accepted.`, 'application_status', `/opportunity-details.html?id=${o._id}`, Math.max(0.3, (now - accepted1.decidedAt) / DAY), chance(0.5));
  }
  await Notification.insertMany(notifs);

  // --- Activity log --------------------------------------------------------------------------------------
  const logs = [];
  const logIt = (actor, action, targetType, targetId, summary, createdAt) => logs.push({ actor, action, targetType, targetId, summary, createdAt });
  for (const c of categories) logIt(adminId, 'category.created', 'Category', c._id, `Category "${c.name}" was created`, ago(170));
  for (const u of userDocs) if (u.role !== 'admin') logIt(u._id, 'user.registered', 'User', u._id, `${u.fullName} registered as ${u.role}`, u.createdAt);
  ORGS.forEach((o, i) => {
    if (o.verification === 'verified') logIt(adminId, 'organization.verified', 'Organization', orgIds[i], `Organization "${o.name}" marked verified`, ago(Math.round(between(90, 110))));
  });
  for (const o of oppDocs) logIt(o.createdBy, 'opportunity.created', 'Opportunity', o._id, `${ORGS[orgIds.findIndex((id) => String(id) === String(o.organization))].name} published "${o.title}"`, o.createdAt);
  for (const a of apps) {
    const v = VOLUNTEERS[volunteerIds.findIndex((id) => String(id) === String(a.volunteer))];
    const o = oppDocs.find((x) => String(x._id) === String(a.opportunity));
    logIt(a.volunteer, 'application.created', 'Application', a._id, `${v.fullName} applied to "${o.title}"`, a.appliedAt);
    if (['accepted', 'rejected'].includes(a.status)) logIt(a.statusHistory[1].changedBy, `application.${a.status}`, 'Application', a._id, `Application for "${o.title}" was ${a.status}`, a.decidedAt);
  }
  for (const h of hourDocs.slice(0, 25)) logIt(h.recordedBy, 'hours.recorded', 'VolunteerHours', h.application, `Recorded ${h.hours}h (${h.attendanceStatus}) for "${h.opportunitySnapshot.title}"`, h.createdAt);
  await ContactMessage.insertMany(CONTACT_MESSAGES.map(({ daysAgo, ...m }) => ({ ...m, createdAt: ago(daysAgo) })));
  for (const m of CONTACT_MESSAGES.filter((x) => x.status === 'new')) logIt(undefined, 'contact.received', 'ContactMessage', undefined, `New contact message from ${m.name}: "${m.subject}"`, ago(m.daysAgo));
  await ActivityLog.insertMany(logs);

  // --- Summary ---------------------------------------------------------------------------------------------
  const counts = {};
  for (const M of models) counts[M.collection.name] = await M.countDocuments();
  const statusCounts = {};
  for (const a of apps) statusCounts[a.status] = (statusCounts[a.status] || 0) + 1;
  const totalHours = (await User.aggregate([{ $group: { _id: null, t: { $sum: '$totalHours' } } }]))[0]?.t || 0;

  console.log('\n[seed] done. Collections:');
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(16)} ${v}`);
  console.log(`  applications by status: ${JSON.stringify(statusCounts)}`);
  console.log(`  total volunteer hours (cached on users): ${totalHours}`);
  console.log(`  open+upcoming opportunities: ${await Opportunity.countDocuments({ status: 'open', endDate: T({ $gte: now }) })}`);
  if (authIds.volunteer || authIds.org || authIds.admin) {
    console.log('\n[seed] demo logins (password = SEED_DEMO_PASSWORD from .env):');
    for (const d of DEMO_ACCOUNTS) console.log(`  ${authIds[d.key] ? 'OK  ' : 'FAIL'} ${d.email}`);
  } else {
    console.log('\n[seed] no demo login accounts were created (Supabase secret key not configured).');
  }
}

main()
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDB().catch(() => {}));
