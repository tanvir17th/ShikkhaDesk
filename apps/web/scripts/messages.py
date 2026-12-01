"""Single source for UI strings. Each leaf is (English, Bangla). Run: python3 scripts/messages.py"""
import json, pathlib

M = {
 "common": {
  "save": ("Save", "সংরক্ষণ"), "saving": ("Saving…", "সংরক্ষণ হচ্ছে…"), "cancel": ("Cancel", "বাতিল"), "create": ("Create", "তৈরি করুন"),
  "edit": ("Edit", "সম্পাদনা"), "add": ("Add", "যোগ করুন"), "search": ("Search", "খুঁজুন"), "loading": ("Loading…", "লোড হচ্ছে…"),
  "retry": ("Try again", "আবার চেষ্টা করুন"), "back": ("Back", "পেছনে"), "next": ("Continue", "পরবর্তী"), "close": ("Close", "বন্ধ"),
  "actions": ("Actions", "কার্যক্রম"), "status": ("Status", "অবস্থা"), "active": ("Active", "সক্রিয়"), "inactive": ("Inactive", "নিষ্ক্রিয়"),
  "all": ("All", "সব"), "optional": ("optional", "ঐচ্ছিক"), "name": ("Name", "নাম"), "nameBn": ("Name (Bangla)", "নাম (বাংলা)"),
  "code": ("Code", "কোড"), "phone": ("Mobile", "মোবাইল"), "email": ("Email", "ইমেইল"), "address": ("Address", "ঠিকানা"),
  "startDate": ("Start date", "শুরুর তারিখ"), "endDate": ("End date", "শেষ তারিখ"), "of": ("of", "এর মধ্যে"),
  "noResults": ("Nothing here yet", "এখনো কিছু নেই"), "errorTitle": ("Couldn’t load this", "লোড করা যায়নি"),
  "reference": ("Reference", "রেফারেন্স"), "signOut": ("Sign out", "সাইন আউট"), "saved": ("Saved", "সংরক্ষিত হয়েছে"),
  "view": ("View", "দেখুন"), "yes": ("Yes", "হ্যাঁ"), "no": ("No", "না"), "previous": ("Previous page", "আগের পৃষ্ঠা"), "nextPage": ("Next page", "পরের পৃষ্ঠা"),
  "showing": ("{from}–{to} of {total}", "{total} এর মধ্যে {from}–{to}"), "required": ("Required", "আবশ্যক"),
 },
 "auth": {
  "title": ("Sign in to ShikkhaDesk", "শিক্ষাডেস্কে সাইন ইন করুন"),
  "subtitle": ("Use the email or mobile number your institution registered.", "আপনার প্রতিষ্ঠানে নিবন্ধিত ইমেইল বা মোবাইল নম্বর ব্যবহার করুন।"),
  "identifier": ("Email or mobile number", "ইমেইল বা মোবাইল নম্বর"), "password": ("Password", "পাসওয়ার্ড"),
  "signIn": ("Sign in", "সাইন ইন"), "signingIn": ("Signing in…", "সাইন ইন হচ্ছে…"),
  "selectTenant": ("Choose an institution", "একটি প্রতিষ্ঠান বেছে নিন"),
  "selectTenantHint": ("You have access to more than one. You can switch any time from the top bar.", "আপনার একাধিক প্রতিষ্ঠানে প্রবেশাধিকার আছে। উপরের বার থেকে যেকোনো সময় পরিবর্তন করতে পারবেন।"),
  "noTenants": ("Your account isn’t linked to any active institution yet.", "আপনার অ্যাকাউন্ট এখনো কোনো সক্রিয় প্রতিষ্ঠানের সাথে যুক্ত নয়।"),
  "platformOnly": ("Platform console screens arrive in a later release.", "প্ল্যাটফর্ম কনসোল পরবর্তী রিলিজে আসছে।"),
 },
 "nav": {
  "years": ("Academic years", "শিক্ষাবর্ষ"), "classesSections": ("Classes & sections", "শ্রেণি ও শাখা"), "subjects": ("Subjects", "বিষয়"),
  "grading": ("Grading scales", "গ্রেডিং স্কেল"), "institution": ("Institution", "প্রতিষ্ঠান"), "staffDirectory": ("Staff", "শিক্ষক ও কর্মী"),
  "studentDirectory": ("Students", "শিক্ষার্থী"), "import": ("Bulk import", "একসাথে আমদানি"),
  "takeAttendance": ("Take attendance", "হাজিরা নিন"), "attendanceSummary": ("Attendance summary", "হাজিরার সারসংক্ষেপ"),
  "examsResults": ("Exams & results", "পরীক্ষা ও ফলাফল"), "assessment": ("Assessment", "মূল্যায়ন"),
 },
 "institution": {
  "title": ("Institution settings", "প্রতিষ্ঠানের সেটিংস"), "profile": ("Profile", "প্রোফাইল"), "type": ("Type", "ধরন"),
  "eiin": ("EIIN", "ইআইআইএন"), "website": ("Website", "ওয়েবসাইট"), "district": ("District", "জেলা"), "timezone": ("Timezone", "সময় অঞ্চল"),
  "logo": ("Logo", "লোগো"), "uploadLogo": ("Upload logo", "লোগো আপলোড"), "uploading": ("Uploading…", "আপলোড হচ্ছে…"),
  "logoHint": ("PNG, JPG or WebP, up to 1 MB. Shown on the sidebar, receipts and result sheets.", "PNG, JPG বা WebP, সর্বোচ্চ ১ MB। সাইডবার, রসিদ ও ফলাফল পত্রে দেখানো হবে।"),
  "campuses": ("Campuses", "ক্যাম্পাস"), "addCampus": ("Add campus", "ক্যাম্পাস যোগ করুন"),
  "departments": ("Departments", "বিভাগ"), "addDepartment": ("Add department", "বিভাগ যোগ করুন"), "staffCount": ("Staff", "কর্মী"),
  "types": {"SCHOOL": ("School", "স্কুল"), "COLLEGE": ("College", "কলেজ"), "SCHOOL_AND_COLLEGE": ("School & College", "স্কুল ও কলেজ"), "MADRASA": ("Madrasa", "মাদ্রাসা"), "OTHER": ("Other", "অন্যান্য")},
 },
 "academics": {
  "yearsTitle": ("Academic years & terms", "শিক্ষাবর্ষ ও টার্ম"), "addYear": ("New academic year", "নতুন শিক্ষাবর্ষ"),
  "current": ("Current", "চলতি"), "makeCurrent": ("Make current", "চলতি করুন"), "terms": ("Terms", "টার্ম"), "addTerm": ("Add term", "টার্ম যোগ করুন"),
  "sequence": ("Order", "ক্রম"), "enrollments": ("Enrollments", "ভর্তি"), "noTerms": ("No terms yet", "এখনো কোনো টার্ম নেই"),
  "overlapHint": ("Years and terms can’t overlap — the database enforces it.", "শিক্ষাবর্ষ ও টার্মের তারিখ একে অপরের সাথে মিলতে পারে না।"),
  "classesTitle": ("Classes & sections", "শ্রেণি ও শাখা"), "addClass": ("New class", "নতুন শ্রেণি"), "level": ("Level", "স্তর"), "stream": ("Group", "বিভাগ"),
  "sections": ("Sections", "শাখা"), "addSection": ("Add section", "শাখা যোগ করুন"), "capacity": ("Capacity", "আসন"), "campus": ("Campus", "ক্যাম্পাস"),
  "subjects": ("Subjects", "বিষয়"), "editSubjects": ("Edit subjects", "বিষয় সম্পাদনা"), "optionalSubject": ("Optional", "ঐচ্ছিক"), "sortOrder": ("Sort order", "ক্রম"),
  "subjectsTitle": ("Subjects", "বিষয়সমূহ"), "addSubject": ("New subject", "নতুন বিষয়"), "subjectType": ("Type", "ধরন"), "usedIn": ("Used in classes", "শ্রেণিতে ব্যবহৃত"),
  "gradingTitle": ("Grading scales", "গ্রেডিং স্কেল"), "version": ("Version {n}", "সংস্করণ {n}"), "newVersion": ("New version", "নতুন সংস্করণ"),
  "publish": ("Publish", "প্রকাশ করুন"), "effectiveFrom": ("Effective from", "কার্যকর"), "letter": ("Grade", "গ্রেড"), "range": ("Marks %", "নম্বর %"),
  "gradePoint": ("Grade point", "গ্রেড পয়েন্ট"), "pass": ("Pass", "পাস"), "addBand": ("Add band", "ব্যান্ড যোগ"), "deleteDraft": ("Delete draft", "খসড়া মুছুন"),
  "frozenHint": ("Published versions are frozen; results keep the version they were calculated with.", "প্রকাশিত সংস্করণ পরিবর্তন করা যায় না; ফলাফল সেই সংস্করণেই থাকে।"),
  "publishTitle": ("Publish grading version {n}", "গ্রেডিং সংস্করণ {n} প্রকাশ"),
  "publishImpact1": ("Version {n} becomes the active scale from {date}", "সংস্করণ {n} {date} থেকে কার্যকর হবে"),
  "publishImpact2": ("The current published version is retired, not changed", "বর্তমান প্রকাশিত সংস্করণ অবসরে যাবে, পরিবর্তিত হবে না"),
  "publishImpact3": ("Bands can never be edited after publishing", "প্রকাশের পর ব্যান্ড আর সম্পাদনা করা যাবে না"),
  "minHint": ("Each band runs from its minimum up to the next band’s minimum.", "প্রতিটি ব্যান্ড তার সর্বনিম্ন থেকে পরের ব্যান্ডের সর্বনিম্ন পর্যন্ত।"),
  "versionStatus": {"DRAFT": ("Draft", "খসড়া"), "PUBLISHED": ("Published", "প্রকাশিত"), "RETIRED": ("Retired", "অবসরপ্রাপ্ত")},
  "levels": {"PRE_PRIMARY": ("Pre-primary", "প্রাক-প্রাথমিক"), "PRIMARY": ("Primary", "প্রাথমিক"), "JUNIOR_SECONDARY": ("Junior secondary", "নিম্ন মাধ্যমিক"), "SECONDARY": ("Secondary", "মাধ্যমিক"), "HIGHER_SECONDARY": ("Higher secondary", "উচ্চ মাধ্যমিক"), "TERTIARY": ("Tertiary", "স্নাতক"), "OTHER": ("Other", "অন্যান্য")},
  "streams": {"GENERAL": ("General", "সাধারণ"), "SCIENCE": ("Science", "বিজ্ঞান"), "BUSINESS_STUDIES": ("Business Studies", "ব্যবসায় শিক্ষা"), "HUMANITIES": ("Humanities", "মানবিক"), "VOCATIONAL": ("Vocational", "কারিগরি")},
  "subjectTypes": {"COMPULSORY": ("Compulsory", "আবশ্যিক"), "ELECTIVE": ("Elective", "নৈর্বাচনিক"), "OPTIONAL": ("Optional", "ঐচ্ছিক"), "RELIGIOUS": ("Religious", "ধর্মীয়")},
 },
 "staff": {
  "title": ("Staff & teachers", "শিক্ষক ও কর্মী"), "add": ("Add staff", "কর্মী যোগ করুন"), "employeeNo": ("Employee ID", "কর্মী আইডি"),
  "employeeNoHint": ("Leave blank to auto-generate (EMP-00001).", "খালি রাখলে স্বয়ংক্রিয়ভাবে তৈরি হবে (EMP-00001)।"),
  "designation": ("Designation", "পদবি"), "department": ("Department", "বিভাগ"), "campus": ("Campus", "ক্যাম্পাস"), "joinDate": ("Joined", "যোগদান"),
  "isTeacher": ("This person teaches", "ইনি শিক্ষকতা করেন"), "teacher": ("Teacher", "শিক্ষক"), "qualification": ("Qualification", "যোগ্যতা"),
  "specialization": ("Specialization", "বিশেষত্ব"), "teachersOnly": ("Teachers only", "শুধু শিক্ষক"), "searchPlaceholder": ("Search name, ID or mobile…", "নাম, আইডি বা মোবাইল দিয়ে খুঁজুন…"),
  "assignments": ("Teaching assignments", "শিক্ষাদান দায়িত্ব"), "addAssignment": ("Assign", "দায়িত্ব দিন"), "role": ("Role", "ভূমিকা"),
  "subject": ("Subject", "বিষয়"), "section": ("Class & section", "শ্রেণি ও শাখা"), "year": ("Academic year", "শিক্ষাবর্ষ"),
  "period": ("Effective", "কার্যকাল"), "ongoing": ("ongoing", "চলমান"), "end": ("End", "শেষ করুন"), "endAssignment": ("End assignment", "দায়িত্ব শেষ করুন"),
  "noAssignments": ("No assignments yet", "এখনো কোনো দায়িত্ব নেই"), "notTeacher": ("Not set up as a teacher.", "শিক্ষক হিসেবে নিবন্ধিত নন।"),
  "activeAssignments": ("Active assignments", "চলমান দায়িত্ব"), "employmentType": ("Employment type", "নিয়োগের ধরন"), "details": ("Details", "বিস্তারিত"),
  "roles": {"SUBJECT_TEACHER": ("Subject teacher", "বিষয় শিক্ষক"), "CLASS_TEACHER": ("Class teacher", "শ্রেণি শিক্ষক")},
  "statuses": {"ACTIVE": ("Active", "কর্মরত"), "ON_LEAVE": ("On leave", "ছুটিতে"), "RESIGNED": ("Resigned", "পদত্যাগকৃত"), "TERMINATED": ("Terminated", "অব্যাহতিপ্রাপ্ত"), "RETIRED": ("Retired", "অবসরপ্রাপ্ত")},
  "types": {"PERMANENT": ("Permanent", "স্থায়ী"), "CONTRACT": ("Contract", "চুক্তিভিত্তিক"), "PART_TIME": ("Part-time", "খণ্ডকালীন"), "GUEST": ("Guest", "অতিথি")},
 },
 "students": {
  "title": ("Students", "শিক্ষার্থী"), "add": ("New student", "নতুন শিক্ষার্থী"), "import": ("Import CSV", "CSV আমদানি"),
  "searchPlaceholder": ("Search name, student ID or guardian mobile…", "নাম, শিক্ষার্থী আইডি বা অভিভাবকের মোবাইল…"),
  "studentNo": ("Student ID", "শিক্ষার্থী আইডি"), "studentNoHint": ("Leave blank to auto-generate.", "খালি রাখলে স্বয়ংক্রিয়ভাবে তৈরি হবে।"),
  "fullName": ("Full name", "পূর্ণ নাম"), "fullNameBn": ("Full name (Bangla)", "পূর্ণ নাম (বাংলা)"), "dob": ("Date of birth", "জন্ম তারিখ"),
  "gender": ("Gender", "লিঙ্গ"), "bloodGroup": ("Blood group", "রক্তের গ্রুপ"), "religion": ("Religion", "ধর্ম"),
  "birthRegNo": ("Birth registration no.", "জন্ম নিবন্ধন নম্বর"), "admissionDate": ("Admission date", "ভর্তির তারিখ"),
  "class": ("Class", "শ্রেণি"), "section": ("Section", "শাখা"), "roll": ("Roll", "রোল"), "year": ("Academic year", "শিক্ষাবর্ষ"),
  "guardian": ("Guardian", "অভিভাবক"), "primaryGuardian": ("Primary guardian", "প্রধান অভিভাবক"), "placement": ("Class placement", "শ্রেণি নির্ধারণ"),
  "presentAddress": ("Present address", "বর্তমান ঠিকানা"), "allClasses": ("All classes", "সব শ্রেণি"), "allSections": ("All sections", "সব শাখা"),
  "allStatuses": ("Active & recent", "সক্রিয় ও সাম্প্রতিক"), "overview": ("Overview", "সারসংক্ষেপ"), "guardians": ("Guardians", "অভিভাবক"),
  "enrollmentHistory": ("Enrollment history", "ভর্তির ইতিহাস"), "statusHistory": ("Status history", "অবস্থার ইতিহাস"),
  "emergency": ("Emergency contacts", "জরুরি যোগাযোগ"), "changeStatus": ("Change status", "অবস্থা পরিবর্তন"), "reason": ("Reason", "কারণ"),
  "effectiveDate": ("Effective date", "কার্যকর তারিখ"), "addGuardian": ("Link guardian", "অভিভাবক যুক্ত করুন"), "relationship": ("Relationship", "সম্পর্ক"),
  "siblings": ("Siblings", "ভাই-বোন"), "makePrimary": ("Make primary", "প্রধান করুন"), "remove": ("Remove", "সরান"), "sensitive": ("Restricted", "সংরক্ষিত"),
  "lookupFound": ("{name} is already registered with this number — guardian of {count, plural, one {# student} other {# students}}.", "{name} এই নম্বরে আগে থেকেই নিবন্ধিত — {count} জন শিক্ষার্থীর অভিভাবক।"),
  "linkExisting": ("Link existing guardian", "বিদ্যমান অভিভাবক যুক্ত করুন"), "differentPerson": ("Enter a different number", "ভিন্ন নম্বর দিন"),
  "linkedTo": ("Will be linked to {name}", "{name}-এর সাথে যুক্ত হবে"), "created": ("Student {no} created", "শিক্ষার্থী {no} তৈরি হয়েছে"),
  "stepStudent": ("Student", "শিক্ষার্থী"), "stepGuardian": ("Guardian", "অভিভাবক"), "stepPlacement": ("Placement", "শ্রেণি"), "stepReview": ("Review", "পর্যালোচনা"),
  "submit": ("Create student", "শিক্ষার্থী তৈরি করুন"), "occupation": ("Occupation", "পেশা"),
  "removeGuardianNote": ("The guardian record stays (other children may use it); only this link is removed.", "অভিভাবকের তথ্য থেকে যাবে (অন্য সন্তানের জন্য ব্যবহৃত হতে পারে); শুধু এই সংযোগটি সরানো হবে।"),
  "reasonHint": ("At least 5 characters · kept in the history and the audit log.", "কমপক্ষে ৫ অক্ষর · ইতিহাস ও অডিট লগে সংরক্ষিত হবে।"), "noEnrollment": ("Not enrolled", "ভর্তি নেই"), "transitionHint": ("Allowed next states only. Leaving Active closes the current enrollment.", "শুধু অনুমোদিত অবস্থাগুলো দেখানো হচ্ছে। সক্রিয় থেকে সরলে চলতি ভর্তি বন্ধ হবে।"),
  "statuses": {"APPLICANT": ("Applicant", "আবেদনকারী"), "ACTIVE": ("Active", "সক্রিয়"), "TRANSFERRED": ("Transferred", "স্থানান্তরিত"), "GRADUATED": ("Graduated", "উত্তীর্ণ"), "WITHDRAWN": ("Withdrawn", "প্রত্যাহৃত"), "ARCHIVED": ("Archived", "সংরক্ষণাগারে")},
  "enrollmentStatuses": {"ACTIVE": ("Current", "চলতি"), "PROMOTED": ("Promoted", "উত্তীর্ণ"), "REPEATED": ("Repeated", "পুনরাবৃত্ত"), "COMPLETED": ("Completed", "সম্পন্ন"), "TRANSFERRED_OUT": ("Transferred out", "স্থানান্তরিত"), "WITHDRAWN": ("Withdrawn", "প্রত্যাহৃত")},
  "genders": {"FEMALE": ("Female", "মহিলা"), "MALE": ("Male", "পুরুষ"), "OTHER": ("Other", "অন্যান্য")},
  "religions": {"ISLAM": ("Islam", "ইসলাম"), "HINDUISM": ("Hinduism", "হিন্দু"), "BUDDHISM": ("Buddhism", "বৌদ্ধ"), "CHRISTIANITY": ("Christianity", "খ্রিস্টান"), "OTHER": ("Other", "অন্যান্য")},
  "relationships": {"FATHER": ("Father", "বাবা"), "MOTHER": ("Mother", "মা"), "LEGAL_GUARDIAN": ("Legal guardian", "আইনগত অভিভাবক"), "GRANDPARENT": ("Grandparent", "দাদা/নানা"), "SIBLING": ("Sibling", "ভাই/বোন"), "UNCLE": ("Uncle", "চাচা/মামা"), "AUNT": ("Aunt", "চাচি/খালা"), "OTHER": ("Other", "অন্যান্য")},
 },
 "import": {
  "title": ("Import students from CSV", "CSV থেকে শিক্ষার্থী আমদানি"),
  "intro": ("Upload a CSV saved as UTF-8. Nothing is saved until every row is valid — then all rows are imported together.", "UTF-8 হিসেবে সংরক্ষিত CSV আপলোড করুন। সব সারি সঠিক না হওয়া পর্যন্ত কিছুই সংরক্ষিত হবে না — এরপর সব সারি একসাথে আমদানি হবে।"),
  "template": ("Download template", "টেমপ্লেট ডাউনলোড"), "chooseFile": ("Choose CSV file", "CSV ফাইল বেছে নিন"), "preview": ("Check file", "ফাইল যাচাই"),
  "checking": ("Checking…", "যাচাই হচ্ছে…"), "rows": ("Rows", "সারি"), "valid": ("Valid", "সঠিক"), "invalid": ("Need fixing", "সংশোধন প্রয়োজন"),
  "issues": ("Issues to fix", "সংশোধনযোগ্য সমস্যা"), "row": ("Row", "সারি"), "column": ("Column", "কলাম"), "problem": ("Problem", "সমস্যা"),
  "commit": ("Import {count} students", "{count} জন শিক্ষার্থী আমদানি করুন"), "importing": ("Importing…", "আমদানি হচ্ছে…"),
  "done": ("Imported {count} students · {created} new guardians · {linked} linked to existing", "{count} জন শিক্ষার্থী আমদানি হয়েছে · নতুন অভিভাবক {created} · বিদ্যমান {linked}"),
  "fixHint": ("Fix these rows in your spreadsheet and check the file again.", "স্প্রেডশিটে এই সারিগুলো ঠিক করে আবার যাচাই করুন।"),
  "guardiansExisting": ("{count} existing guardians will be linked (siblings)", "{count} জন বিদ্যমান অভিভাবক যুক্ত হবেন (ভাই-বোন)"),
  "guardiansNew": ("{count} new guardians", "{count} জন নতুন অভিভাবক"), "sample": ("Preview (first rows)", "প্রিভিউ (প্রথম সারিগুলো)"),
 },
}

M["attendance"] = {
  "title": ("Take attendance", "হাজিরা নিন"), "section": ("Class & section", "শ্রেণি ও শাখা"), "date": ("Date", "তারিখ"),
  "subject": ("Subject", "বিষয়"), "daily": ("Daily roll call", "দৈনিক হাজিরা"), "myClasses": ("My classes", "আমার ক্লাস"), "otherClasses": ("Other classes (view)", "অন্যান্য ক্লাস (দেখা)"),
  "markAllPresent": ("Mark all present", "সবাইকে উপস্থিত"), "saveDraft": ("Save draft", "খসড়া সংরক্ষণ"), "submit": ("Submit attendance", "হাজিরা জমা দিন"),
  "submitted": ("Submitted", "জমা হয়েছে"), "draft": ("Draft", "খসড়া"), "notTaken": ("Not taken yet", "এখনো নেওয়া হয়নি"), "unsaved": ("Unsaved changes", "অসংরক্ষিত পরিবর্তন"),
  "readOnly": ("You can view this class but not take its attendance.", "আপনি এই ক্লাসটি দেখতে পারেন, কিন্তু হাজিরা নিতে পারেন না।"),
  "future": ("Attendance can’t be taken for a future date.", "ভবিষ্যতের তারিখে হাজিরা নেওয়া যায় না।"),
  "shortcuts": ("Shortcuts: P A L E set status · ↑ ↓ move · Shift+P all present", "শর্টকাট: P A L E অবস্থা · ↑ ↓ সরানো · Shift+P সবাই উপস্থিত"),
  "correctTitle": ("Correct submitted attendance", "জমা দেওয়া হাজিরা সংশোধন"),
  "correctHint": ("{name}: {from} → {to}. The original stays in history and the change is audited.", "{name}: {from} → {to}। মূল তথ্য ইতিহাসে থাকবে এবং পরিবর্তনটি অডিট লগে যাবে।"),
  "corrected": ("Corrected", "সংশোধিত"), "noStudents": ("No students are on this section’s roll for that date.", "এই তারিখে এই শাখায় কোনো শিক্ষার্থী নেই।"),
  "summaryTitle": ("Attendance summary", "হাজিরার সারসংক্ষেপ"), "from": ("From", "থেকে"), "to": ("To", "পর্যন্ত"), "sessions": ("Days taken", "হাজিরার দিন"),
  "overall": ("Overall", "সামগ্রিক"), "percent": ("Attendance %", "হাজিরা %"), "byDay": ("By day", "দিনভিত্তিক"), "low": ("Below 75%", "৭৫%-এর নিচে"),
  "noSessions": ("No submitted attendance in this period.", "এই সময়ে জমা দেওয়া কোনো হাজিরা নেই।"),
  "policy": ("Late counts as attended; excused days are left out of the percentage.", "দেরিতে আসা উপস্থিত ধরা হয়; ছুটির দিন শতাংশে গণনা হয় না।"),
  "statuses": {"PRESENT": ("Present", "উপস্থিত"), "ABSENT": ("Absent", "অনুপস্থিত"), "LATE": ("Late", "দেরি"), "EXCUSED": ("Excused", "ছুটি")},
}
M["exams"] = {
  "title": ("Exams & results", "পরীক্ষা ও ফলাফল"), "create": ("New exam", "নতুন পরীক্ষা"), "code": ("Code", "কোড"), "name": ("Exam name", "পরীক্ষার নাম"),
  "term": ("Term", "টার্ম"), "grading": ("Grading scale", "গ্রেডিং স্কেল"), "classes": ("Classes", "শ্রেণি"), "components": ("Assessment components", "মূল্যায়নের অংশ"),
  "maxMarks": ("Max", "পূর্ণমান"), "passMarks": ("Pass", "পাস নম্বর"), "weight": ("Weight %", "ভার %"), "addComponent": ("Add component", "অংশ যোগ করুন"),
  "weightsHint": ("Weights must add up to 100%. Applied to every subject; adjustable per subject before marks are entered.", "ভার মোট ১০০% হতে হবে। সব বিষয়ে প্রযোজ্য; নম্বর দেওয়ার আগে বিষয়ভিত্তিক পরিবর্তন করা যাবে।"),
  "pinned": ("Graded with {scale} v{version} — fixed for this exam", "{scale} v{version} দিয়ে মূল্যায়ন — এই পরীক্ষার জন্য স্থির"),
  "noExams": ("No exams for this year yet.", "এই বছরে এখনো কোনো পরীক্ষা নেই।"), "open": ("Open", "খুলুন"),
  "marksEntry": ("Marks entry", "নম্বর প্রদান"), "results": ("Results", "ফলাফল"), "revisions": ("Revisions", "সংশোধন"),
  "progress": ("{entered} of {expected} marks", "{expected}টির মধ্যে {entered}টি নম্বর"), "absent": ("AB", "অনু"), "total": ("Total", "মোট"),
  "keyboard": ("Enter / ↓ next student · ↑ previous · type AB for absent", "Enter / ↓ পরের শিক্ষার্থী · ↑ আগের · অনুপস্থিত হলে AB লিখুন"),
  "saveMarks": ("Save marks", "নম্বর সংরক্ষণ"), "locked": ("Marks are locked at this stage.", "এই ধাপে নম্বর লক করা আছে।"), "notYours": ("View only — you don’t teach this subject here.", "শুধু দেখা — আপনি এখানে এই বিষয় পড়ান না।"),
  "outOfRange": ("0–{max}", "০–{max}"), "compute": ("Compute results", "ফলাফল গণনা"), "computed": ("Computed {students} results · {missing} marks missing", "{students}টি ফলাফল গণনা হয়েছে · {missing}টি নম্বর বাকি"),
  "rank": ("Rank", "মেধাক্রম"), "gpa": ("GPA", "জিপিএ"), "grade": ("Grade", "গ্রেড"), "percentage": ("%", "%"), "pass": ("Pass", "পাস"), "fail": ("Fail", "ফেল"),
  "transcript": ("Mark sheet", "নম্বরপত্র"), "noResults": ("Compute results to see them here.", "ফলাফল দেখতে প্রথমে গণনা করুন।"),
  "toReviewed": ("Mark as reviewed", "পর্যালোচিত হিসেবে চিহ্নিত"), "toApproved": ("Approve", "অনুমোদন"), "toPublished": ("Publish", "প্রকাশ"), "reopen": ("Reopen to draft", "খসড়ায় ফেরত"),
  "publishTitle": ("Publish results — {klass}", "ফলাফল প্রকাশ — {klass}"),
  "publishImpact1": ("{count} students’ results become visible to students and guardians", "{count} জন শিক্ষার্থীর ফলাফল শিক্ষার্থী ও অভিভাবকদের কাছে দৃশ্যমান হবে"),
  "publishImpact2": ("Marks and results are frozen; later changes need a revision with a reason", "নম্বর ও ফলাফল স্থির হবে; পরে পরিবর্তনে কারণসহ সংশোধন লাগবে"),
  "publishImpact3": ("Grading stays on {scale} v{version}", "গ্রেডিং {scale} v{version}-এ থাকবে"),
  "reopenTitle": ("Reopen results for editing", "সম্পাদনার জন্য ফলাফল খুলুন"), "reopenHint": ("Reviews and approvals are cleared; marks become editable again.", "পর্যালোচনা ও অনুমোদন মুছে যাবে; নম্বর আবার সম্পাদনযোগ্য হবে।"),
  "newRevision": ("Revise a published result", "প্রকাশিত ফলাফল সংশোধন"), "student": ("Student", "শিক্ষার্থী"), "revisionReason": ("Reason (e.g. re-scrutiny outcome)", "কারণ (যেমন পুনঃনিরীক্ষার ফল)"),
  "noRevisions": ("No revisions — published results are unchanged.", "কোনো সংশোধন নেই — প্রকাশিত ফলাফল অপরিবর্তিত।"), "before": ("Before", "আগে"), "after": ("After", "পরে"),
  "studentsCount": ("{count, plural, one {# student} other {# students}}", "{count} জন শিক্ষার্থী"),
  "changedCount": ("{count} changed", "{count}টি পরিবর্তিত"), "subjectLabel": ("Subject", "বিষয়"),
  "workflowHint": ("Draft → Reviewed → Approved → Published. Published results change only through revisions.", "খসড়া → পর্যালোচিত → অনুমোদিত → প্রকাশিত। প্রকাশের পর শুধু সংশোধনের মাধ্যমে পরিবর্তন।"),
  "statuses": {"DRAFT": ("Draft", "খসড়া"), "REVIEWED": ("Reviewed", "পর্যালোচিত"), "APPROVED": ("Approved", "অনুমোদিত"), "PUBLISHED": ("Published", "প্রকাশিত")},
}
M["transcript"] = {
  "title": ("Academic transcript", "একাডেমিক ট্রান্সক্রিপ্ট"), "markSheet": ("Mark sheet", "নম্বরপত্র"), "print": ("Print / save PDF", "প্রিন্ট / PDF"),
  "student": ("Student", "শিক্ষার্থী"), "studentId": ("Student ID", "শিক্ষার্থী আইডি"), "class": ("Class", "শ্রেণি"), "section": ("Section", "শাখা"), "roll": ("Roll", "রোল"),
  "year": ("Academic year", "শিক্ষাবর্ষ"), "exam": ("Examination", "পরীক্ষা"), "dob": ("Date of birth", "জন্ম তারিখ"), "guardian": ("Guardian", "অভিভাবক"),
  "subject": ("Subject", "বিষয়"), "marks": ("Marks obtained", "প্রাপ্ত নম্বর"), "full": ("Full marks", "পূর্ণমান"), "letter": ("Letter grade", "লেটার গ্রেড"), "gp": ("Grade point", "গ্রেড পয়েন্ট"),
  "optional": ("4th subject", "৪র্থ বিষয়"), "total": ("Total", "মোট"), "gpa": ("GPA", "জিপিএ"), "gpaNoOpt": ("GPA (without 4th subject)", "জিপিএ (৪র্থ বিষয় ছাড়া)"),
  "result": ("Result", "ফলাফল"), "passed": ("PASSED", "উত্তীর্ণ"), "failed": ("FAILED", "অনুত্তীর্ণ"), "position": ("Merit position", "মেধাক্রম"),
  "legend": ("Grading scale", "গ্রেডিং পদ্ধতি"), "classTeacher": ("Class teacher", "শ্রেণি শিক্ষক"), "principal": ("Principal / Head", "অধ্যক্ষ / প্রধান শিক্ষক"),
  "footer": ("Graded with {scale} v{version}{revision} · {status} · Generated {date}", "{scale} v{version}{revision} দিয়ে মূল্যায়িত · {status} · তৈরি {date}"),
  "revisionNote": (" · revision {n}", " · সংশোধন {n}"), "draftWatermark": ("NOT PUBLISHED — internal preview", "অপ্রকাশিত — অভ্যন্তরীণ প্রিভিউ"),
  "none": ("No published results yet.", "এখনো কোনো প্রকাশিত ফলাফল নেই।"), "absent": ("Absent", "অনুপস্থিত"), "results": ("Results", "ফলাফল"), "attendance": ("Attendance", "হাজিরা"),
}

M["group"] = {"overview": ("Overview", "সংক্ষিপ্ত চিত্র"), "finance": ("Fees & accounts", "ফি ও হিসাব")}
M["nav"].update({
  "dashboard": ("Dashboard", "ড্যাশবোর্ড"), "reports": ("Reports", "রিপোর্ট"), "collect": ("Collect fees", "ফি আদায়"),
  "invoices": ("Invoices", "ইনভয়েস"), "payments": ("Payments & receipts", "পেমেন্ট ও রসিদ"), "concessions": ("Concessions", "ছাড় ও বৃত্তি"),
  "feeSetup": ("Fee setup", "ফি নির্ধারণ"),
})
M["finance"] = {
  "amount": ("Amount", "পরিমাণ"), "amountTk": ("Amount (৳)", "পরিমাণ (৳)"), "due": ("Due", "বকেয়া"), "paid": ("Paid", "পরিশোধিত"), "billed": ("Billed", "ধার্য"),
  "discount": ("Concession", "ছাড়"), "net": ("Net", "নিট"), "total": ("Total", "মোট"), "outstanding": ("Outstanding", "বকেয়া"),
  "student": ("Student", "শিক্ষার্থী"), "findStudent": ("Search by name or student ID", "নাম বা শিক্ষার্থী আইডি দিয়ে খুঁজুন"),
  "invoice": ("Invoice", "ইনভয়েস"), "invoiceNo": ("Invoice no.", "ইনভয়েস নং"), "issueDate": ("Issued", "ইস্যুর তারিখ"), "dueDate": ("Due date", "শেষ তারিখ"),
  "overdue": ("Overdue", "মেয়াদোত্তীর্ণ"), "overdueOnly": ("Overdue only", "শুধু মেয়াদোত্তীর্ণ"), "line": ("Fee line", "ফি খাত"), "feeType": ("Fee type", "ফির ধরন"),
  "category": ("Category", "শ্রেণিবিভাগ"), "frequency": ("Frequency", "পুনরাবৃত্তি"), "note": ("Note", "নোট"), "method": ("Method", "মাধ্যম"),
  "receivedOn": ("Received on", "গ্রহণের তারিখ"), "reference": ("Transaction / cheque ref.", "লেনদেন / চেক নম্বর"), "payerName": ("Paid by (name)", "পরিশোধকারীর নাম"),
  "payment": ("Payment", "পেমেন্ট"), "paymentNo": ("Payment no.", "পেমেন্ট নং"), "receipt": ("Receipt", "রসিদ"), "receiptNo": ("Receipt no.", "রসিদ নং"),
  "recordedBy": ("Received by", "গ্রহণকারী"), "allocations": ("Applied to", "যে খাতে জমা"), "unallocated": ("Unallocated credit", "অবণ্টিত জমা"),
  "statuses": {"ISSUED": ("Unpaid", "অপরিশোধিত"), "PARTIALLY_PAID": ("Part paid", "আংশিক পরিশোধিত"), "PAID": ("Paid", "পরিশোধিত"), "VOID": ("Void", "বাতিল"),
               "PENDING": ("Pending", "অপেক্ষমাণ"), "CONFIRMED": ("Confirmed", "নিশ্চিত"), "FAILED": ("Failed", "ব্যর্থ"), "REVERSED": ("Reversed", "রিভার্সড"),
               "APPROVED": ("Approved", "অনুমোদিত"), "REJECTED": ("Rejected", "প্রত্যাখ্যাত")},
  "methods": {"CASH": ("Cash", "নগদ"), "BANK_TRANSFER": ("Bank transfer", "ব্যাংক ট্রান্সফার"), "MOBILE_BANKING": ("Mobile banking", "মোবাইল ব্যাংকিং"),
              "ONLINE_GATEWAY": ("Online gateway", "অনলাইন গেটওয়ে"), "CHEQUE": ("Cheque", "চেক")},
  "categories": {"TUITION": ("Tuition", "বেতন"), "ADMISSION": ("Admission", "ভর্তি"), "EXAM": ("Exam", "পরীক্ষা"), "LAB": ("Lab", "ল্যাব"), "TRANSPORT": ("Transport", "পরিবহন"),
                 "LIBRARY": ("Library", "গ্রন্থাগার"), "SESSION": ("Session", "সেশন"), "OTHER": ("Other", "অন্যান্য")},
  "frequencies": {"ONE_TIME": ("One-time", "এককালীন"), "MONTHLY": ("Monthly", "মাসিক"), "TERM": ("Per term", "টার্মভিত্তিক"), "YEARLY": ("Yearly", "বার্ষিক")},
  "concessionTypes": {"DISCOUNT": ("Discount", "ছাড়"), "SCHOLARSHIP": ("Scholarship", "বৃত্তি"), "WAIVER": ("Waiver", "মওকুফ")},
  # setup
  "setupTitle": ("Fee setup", "ফি নির্ধারণ"), "feeTypes": ("Fee types", "ফির ধরন"), "addFeeType": ("New fee type", "নতুন ফির ধরন"),
  "structures": ("Fee structures", "ফি কাঠামো"), "addStructure": ("New fee structure", "নতুন ফি কাঠামো"), "editStructure": ("Edit fee structure", "ফি কাঠামো সম্পাদনা"),
  "structureName": ("Structure name", "কাঠামোর নাম"), "class": ("Class", "শ্রেণি"), "campus": ("Campus", "ক্যাম্পাস"), "allCampuses": ("All campuses", "সব ক্যাম্পাস"),
  "addLine": ("Add line", "খাত যোগ করুন"), "lineLabel": ("Label", "খাতের নাম"), "deleteStructure": ("Delete structure", "কাঠামো মুছুন"),
  "structureHint": ("Invoices copy their amounts, so editing a structure never changes bills already issued.", "ইনভয়েসে অঙ্ক কপি হয়, তাই কাঠামো বদলালে আগের বিল বদলায় না।"),
  "generate": ("Generate invoices", "ইনভয়েস তৈরি"), "generateTitle": ("Generate invoices — {name}", "ইনভয়েস তৈরি — {name}"),
  "period": ("Billing period", "বিলিং সময়কাল"), "periodHint": ("e.g. 2026-12 or HY-2026. The same period never bills a student twice.", "যেমন 2026-12 বা HY-2026। একই সময়কালে একজনকে দুবার বিল করা হয় না।"),
  "linesToBill": ("Lines to bill", "যে খাতগুলো বিল হবে"), "allSections": ("All sections", "সব শাখা"), "preview": ("Preview", "প্রিভিউ"),
  "previewSummary": ("{create} new invoices · {skipped} already billed · {total} in total", "{create}টি নতুন ইনভয়েস · {skipped}টি আগেই বিল হয়েছে · মোট {total}"),
  "confirmGenerate": ("Issue {count} invoices", "{count}টি ইনভয়েস ইস্যু করুন"), "generated": ("{count} invoices issued", "{count}টি ইনভয়েস ইস্যু হয়েছে"),
  "alreadyBilled": ("Already billed", "আগেই বিল হয়েছে"), "perStudent": ("Per student", "প্রতি শিক্ষার্থী"),
  # invoices
  "invoicesTitle": ("Invoices", "ইনভয়েস"), "newInvoice": ("New invoice", "নতুন ইনভয়েস"), "noInvoices": ("No invoices match these filters.", "এই ফিল্টারে কোনো ইনভয়েস নেই।"),
  "void": ("Void invoice", "ইনভয়েস বাতিল"), "voidTitle": ("Void {number}", "{number} বাতিল"),
  "voidHint": ("The invoice stays on record marked void, with your reason. Invoices with payments can’t be voided — reverse the payments first.", "ইনভয়েসটি কারণসহ ‘বাতিল’ হিসেবে রেকর্ডে থাকবে। পেমেন্ট থাকলে আগে পেমেন্ট রিভার্স করুন।"),
  "reason": ("Reason", "কারণ"), "reasonHint": ("At least 10 characters. Stored in the audit log.", "কমপক্ষে ১০ অক্ষর। অডিট লগে সংরক্ষিত হয়।"),
  "requestConcession": ("Request concession", "ছাড়ের অনুরোধ"), "concessionHint": ("Applied only after someone else approves it.", "অন্য কেউ অনুমোদন দিলেই কেবল প্রযোজ্য হবে।"),
  "collect": ("Collect payment", "পেমেন্ট গ্রহণ"), "history": ("Payment history", "পেমেন্টের ইতিহাস"), "noPayments": ("No payments yet.", "এখনো কোনো পেমেন্ট নেই।"),
  "voidedBecause": ("Voided: {reason}", "বাতিলের কারণ: {reason}"), "printInvoice": ("Print", "প্রিন্ট"),
  # collect
  "collectTitle": ("Collect fees", "ফি আদায়"), "pickStudent": ("Find a student to see what they owe.", "বকেয়া দেখতে একজন শিক্ষার্থী খুঁজুন।"),
  "openInvoices": ("Open invoices", "অপরিশোধিত ইনভয়েস"), "nothingDue": ("Nothing is due. All invoices are settled.", "কোনো বকেয়া নেই। সব ইনভয়েস পরিশোধিত।"),
  "allocation": ("Allocation", "বণ্টন"), "fifo": ("Oldest due first", "পুরোনো বকেয়া আগে"), "manual": ("Choose lines", "খাত বেছে নিন"),
  "fifoHint": ("The payment settles the oldest due lines first.", "পেমেন্টটি প্রথমে সবচেয়ে পুরোনো বকেয়া খাতে জমা হবে।"),
  "allocTotal": ("Allocated {allocated} of {amount}", "{amount} এর মধ্যে {allocated} বণ্টিত"),
  "payAll": ("Pay full due", "সম্পূর্ণ বকেয়া"), "record": ("Record payment & issue receipt", "পেমেন্ট গ্রহণ ও রসিদ"),
  "recording": ("Recording…", "সংরক্ষণ হচ্ছে…"), "tooMuch": ("More than the total due ({due}).", "মোট বকেয়ার ({due}) চেয়ে বেশি।"),
  "badAmount": ("Enter an amount like 1500 or 1500.50", "১৫০০ বা ১৫০০.৫০ এর মতো পরিমাণ লিখুন"), "refRequired": ("Required for non-cash payments", "নগদ ছাড়া অন্য মাধ্যমে আবশ্যক"),
  "payOnline": ("Pay online (sandbox)", "অনলাইনে পরিশোধ (স্যান্ডবক্স)"),
  "idempotent": ("Safe to retry: a double-click or a flaky network can’t charge twice.", "নিরাপদে আবার চেষ্টা করা যায়: দুবার ক্লিক বা নেটওয়ার্ক সমস্যায় দুবার চার্জ হবে না।"),
  "summary": ("Account summary", "হিসাবের সারাংশ"), "recent": ("Recent payments", "সাম্প্রতিক পেমেন্ট"),
  # payments & receipt
  "paymentsTitle": ("Payments & receipts", "পেমেন্ট ও রসিদ"), "confirmedTotal": ("Confirmed in view: {amount}", "তালিকায় নিশ্চিত: {amount}"),
  "from": ("From", "থেকে"), "to": ("To", "পর্যন্ত"), "moneyReceipt": ("Money receipt", "টাকা প্রাপ্তির রসিদ"), "printReceipt": ("Print / save PDF", "প্রিন্ট / PDF"),
  "receivedFrom": ("Received from", "যার কাছ থেকে গৃহীত"), "inWords": ("Amount", "পরিমাণ"), "verifyAt": ("Verify this receipt at {url}", "রসিদটি যাচাই করুন: {url}"),
  "verificationCode": ("Verification code", "যাচাই কোড"), "authorised": ("Authorised signature", "অনুমোদিত স্বাক্ষর"),
  "reversedStamp": ("REVERSED — this receipt is no longer valid", "রিভার্সড — এই রসিদ আর বৈধ নয়"),
  "reverse": ("Reverse / refund", "রিভার্স / ফেরত"), "reverseTitle": ("Reverse payment {number}", "পেমেন্ট {number} রিভার্স"),
  "reverseImpact1": ("{amount} is removed from the invoices it paid; they become due again", "{amount} সংশ্লিষ্ট ইনভয়েস থেকে বাদ যাবে; সেগুলো আবার বকেয়া হবে"),
  "reverseImpact2": ("The payment and receipt stay on record, marked reversed", "পেমেন্ট ও রসিদ রেকর্ডে থাকবে, ‘রিভার্সড’ চিহ্নসহ"),
  "reverseImpact3": ("This is a high-risk action and is written to the audit log", "এটি একটি ঝুঁকিপূর্ণ কাজ এবং অডিট লগে লেখা হবে"),
  "reversalType": ("Type", "ধরন"), "typeReversal": ("Reversal (bounced / recorded in error)", "রিভার্সাল (চেক ফেরত / ভুল এন্ট্রি)"), "typeRefund": ("Refund (money returned)", "ফেরত (টাকা ফেরত দেওয়া হয়েছে)"),
  "refundReference": ("Refund transaction ref.", "ফেরতের লেনদেন নম্বর"), "reversedBy": ("{type} by {name} on {date}: {reason}", "{date} তারিখে {name} কর্তৃক {type}: {reason}"),
  "gatewayPending": ("Waiting for the payment provider to confirm… This page updates automatically.", "পেমেন্ট প্রদানকারীর নিশ্চিতকরণের অপেক্ষা… পাতাটি নিজে থেকেই হালনাগাদ হবে।"),
  "gatewayConfirmed": ("Payment confirmed by the provider.", "প্রদানকারী পেমেন্ট নিশ্চিত করেছে।"),
  "gatewayFailed": ("The payment was declined or cancelled. Nothing was charged.", "পেমেন্টটি প্রত্যাখ্যাত বা বাতিল হয়েছে। কোনো টাকা কাটা হয়নি।"),
  "noPaymentsFound": ("No payments match these filters.", "এই ফিল্টারে কোনো পেমেন্ট নেই।"),
  # concessions
  "concessionsTitle": ("Concessions", "ছাড় ও বৃত্তি"), "requestedBy": ("Requested by", "অনুরোধকারী"), "decidedBy": ("Decided by", "সিদ্ধান্তদাতা"),
  "approve": ("Approve", "অনুমোদন"), "reject": ("Reject", "প্রত্যাখ্যান"), "decisionNote": ("Decision note", "সিদ্ধান্তের নোট"),
  "decideTitle": ("{type} of {amount} for {student}", "{student} এর জন্য {amount} {type}"),
  "sodHint": ("You can’t decide requests you made yourself.", "নিজের করা অনুরোধে আপনি সিদ্ধান্ত দিতে পারবেন না।"), "noConcessions": ("No concessions here.", "এখানে কোনো ছাড় নেই।"),
  "type": ("Type", "ধরন"),
}
M["dashboard"] = {
  "title": ("Dashboard", "ড্যাশবোর্ড"), "greeting": ("Here’s how {name} is doing today.", "আজ {name} এর অবস্থা এক নজরে।"),
  "collectedToday": ("Collected today", "আজ আদায়"), "collectedMonth": ("This month", "এই মাসে"), "outstanding": ("Outstanding dues", "মোট বকেয়া"),
  "overdue": ("Overdue", "মেয়াদোত্তীর্ণ"), "overdueStudents": ("{count} students · {invoices} invoices", "{count} জন শিক্ষার্থী · {invoices}টি ইনভয়েস"),
  "collectionRate": ("Collection vs billed (this academic year)", "আদায় বনাম ধার্য (চলতি শিক্ষাবর্ষ)"), "rateOf": ("{collected} of {billed}", "{billed} এর মধ্যে {collected}"),
  "last14": ("Net collection — last 14 days", "নিট আদায় — গত ১৪ দিন"), "byMethod": ("This month by method", "এই মাসে মাধ্যম অনুযায়ী"),
  "attendanceToday": ("Attendance today", "আজকের হাজিরা"), "attendanceMine": ("My sections — attendance today", "আমার শাখা — আজকের হাজিরা"),
  "sectionsSubmitted": ("{count} sections submitted", "{count}টি শাখা জমা দিয়েছে"), "last7": ("Attendance — last 7 days", "হাজিরা — গত ৭ দিন"),
  "notTaken": ("Not taken yet", "এখনো নেওয়া হয়নি"), "activeStudents": ("Active students", "সক্রিয় শিক্ষার্থী"), "admitted": ("{count} admitted this month", "এই মাসে {count} জন ভর্তি"),
  "byClass": ("Enrollment by class", "শ্রেণিভিত্তিক ভর্তি"), "approvals": ("Waiting for your approval", "আপনার অনুমোদনের অপেক্ষায়"),
  "pendingConcessions": ("{count, plural, =0 {No concession requests} one {# concession request} other {# concession requests}}", "{count}টি ছাড়ের অনুরোধ"),
  "review": ("Review", "দেখুন"), "nothing": ("Nothing to show for your role yet.", "আপনার ভূমিকার জন্য এখনো দেখানোর মতো কিছু নেই।"),
}
M["reports"] = {
  "title": ("Reports", "রিপোর্ট"), "run": ("Run report", "রিপোর্ট দেখুন"), "csv": ("Export CSV", "CSV এক্সপোর্ট"), "pdf": ("Print / PDF", "প্রিন্ট / PDF"),
  "auditHint": ("Exports are recorded in the audit log with their filters.", "এক্সপোর্ট তার ফিল্টারসহ অডিট লগে সংরক্ষিত হয়।"),
  "names": {"student-ledger": ("Student ledger", "শিক্ষার্থীর খতিয়ান"), "outstanding-dues": ("Outstanding dues register", "বকেয়া রেজিস্টার"),
            "daily-collection": ("Daily collection summary", "দৈনিক আদায় সারাংশ"), "exam-tabulation": ("Exam tabulation sheet", "পরীক্ষার টেবুলেশন শিট")},
  "descriptions": {"student-ledger": ("Every charge, concession, payment and reversal for one student, with a running balance.", "একজন শিক্ষার্থীর সব ধার্য, ছাড়, পেমেন্ট ও রিভার্সাল, চলমান স্থিতিসহ।"),
                   "outstanding-dues": ("Who owes what, oldest due first. Filter by class or section.", "কার কত বকেয়া, পুরোনো আগে। শ্রেণি বা শাখা দিয়ে ফিল্টার করুন।"),
                   "daily-collection": ("Money in by day and method, net of reversals.", "দিন ও মাধ্যম অনুযায়ী আদায়, রিভার্সাল বাদে।"),
                   "exam-tabulation": ("Subject marks and grades for every student in an exam class.", "একটি পরীক্ষার শ্রেণির সব শিক্ষার্থীর বিষয়ভিত্তিক নম্বর ও গ্রেড।")},
  "pickExam": ("Exam & class", "পরীক্ষা ও শ্রেণি"), "year": ("Academic year", "শিক্ষাবর্ষ"), "minDue": ("Minimum due (৳)", "সর্বনিম্ন বকেয়া (৳)"), "section": ("Section", "শাখা"),
  "generated": ("Generated {date} by {name}", "{date} তারিখে {name} কর্তৃক প্রস্তুত"), "rows": ("{count} rows", "{count}টি সারি"), "totals": ("Total", "মোট"),
  "chooseFilters": ("Choose the filters above and run the report.", "উপরের ফিল্টার বেছে রিপোর্ট দেখুন।"), "filters": ("Filters", "ফিল্টার"),
}
M["verify"] = {
  "title": ("Verify a receipt", "রসিদ যাচাই"), "hint": ("Enter the code printed at the bottom of a ShikkhaDesk money receipt.", "শিক্ষাডেস্ক রসিদের নিচে ছাপা কোডটি লিখুন।"),
  "code": ("Verification code", "যাচাই কোড"), "check": ("Verify", "যাচাই করুন"), "valid": ("Genuine receipt", "আসল রসিদ"),
  "validHint": ("This receipt matches the institution’s records.", "এই রসিদটি প্রতিষ্ঠানের রেকর্ডের সাথে মিলে যায়।"),
  "reversed": ("Receipt was reversed", "রসিদটি রিভার্স করা হয়েছে"), "reversedHint": ("The payment was later reversed or refunded. This receipt is no longer valid.", "পেমেন্টটি পরে রিভার্স বা ফেরত দেওয়া হয়েছে। এই রসিদ আর বৈধ নয়।"),
  "tampered": ("Doesn’t match", "মিলছে না"), "tamperedHint": ("The record behind this receipt has changed. Contact the institution’s accounts office.", "এই রসিদের তথ্য পরিবর্তিত হয়েছে। প্রতিষ্ঠানের হিসাব শাখায় যোগাযোগ করুন।"),
  "notFound": ("No receipt with this code", "এই কোডে কোনো রসিদ নেই"), "notFoundHint": ("Check the code and try again.", "কোডটি মিলিয়ে আবার চেষ্টা করুন।"),
  "institution": ("Institution", "প্রতিষ্ঠান"), "student": ("Student", "শিক্ষার্থী"), "receipt": ("Receipt", "রসিদ"), "amount": ("Amount", "পরিমাণ"), "date": ("Date", "তারিখ"),
  "privacy": ("Only minimal, partly hidden details are shown.", "শুধু ন্যূনতম, আংশিক লুকানো তথ্য দেখানো হয়।"),
}

M["group"]["portal"] = ("My school", "আমার প্রতিষ্ঠান")
M["nav"].update({
  "admissions": ("Admissions", "ভর্তি আবেদন"), "timetable": ("Class routine", "ক্লাস রুটিন"), "notices": ("Notices", "নোটিশ"),
  "portalHome": ("Home", "হোম"), "portalTimetable": ("Routine", "রুটিন"), "portalAttendance": ("Attendance", "হাজিরা"),
  "portalResults": ("Results", "ফলাফল"), "portalFees": ("Fees", "ফি"), "portalNotices": ("Notices", "নোটিশ"),
})
WEEKDAYS = {"0": ("Sunday", "রবিবার"), "1": ("Monday", "সোমবার"), "2": ("Tuesday", "মঙ্গলবার"), "3": ("Wednesday", "বুধবার"), "4": ("Thursday", "বৃহস্পতিবার"), "5": ("Friday", "শুক্রবার"), "6": ("Saturday", "শনিবার")}
WEEKDAYS_SHORT = {"0": ("Sun", "রবি"), "1": ("Mon", "সোম"), "2": ("Tue", "মঙ্গল"), "3": ("Wed", "বুধ"), "4": ("Thu", "বৃহঃ"), "5": ("Fri", "শুক্র"), "6": ("Sat", "শনি")}
M["admissions"] = {
  "title": ("Admissions", "ভর্তি আবেদন"), "new": ("New application", "নতুন আবেদন"), "number": ("Application no.", "আবেদন নং"),
  "applicant": ("Applicant", "আবেদনকারী"), "class": ("Class applied for", "আবেদিত শ্রেণি"), "year": ("Academic year", "শিক্ষাবর্ষ"), "campus": ("Campus", "ক্যাম্পাস"),
  "dob": ("Date of birth", "জন্ম তারিখ"), "gender": ("Gender", "লিঙ্গ"), "birthReg": ("Birth registration no.", "জন্ম নিবন্ধন নং"),
  "previousSchool": ("Previous school", "পূর্ববর্তী প্রতিষ্ঠান"), "previousResult": ("Previous result", "পূর্ববর্তী ফলাফল"), "address": ("Address", "ঠিকানা"),
  "guardian": ("Guardian", "অভিভাবক"), "guardianName": ("Guardian’s name", "অভিভাবকের নাম"), "guardianPhone": ("Guardian’s mobile", "অভিভাবকের মোবাইল"),
  "guardianEmail": ("Guardian’s email", "অভিভাবকের ইমেইল"), "relationship": ("Relationship", "সম্পর্ক"), "submitted": ("Submitted", "জমা"), "source": ("Source", "মাধ্যম"),
  "sources": {"ONLINE": ("Online", "অনলাইন"), "STAFF": ("Office", "অফিস")},
  "statuses": {"SUBMITTED": ("Submitted", "জমা হয়েছে"), "SHORTLISTED": ("Shortlisted", "সংক্ষিপ্ত তালিকায়"), "WAITLISTED": ("Waitlisted", "অপেক্ষমাণ"), "OFFERED": ("Offered", "আসন প্রস্তাবিত"),
               "ACCEPTED": ("Accepted", "গৃহীত"), "REJECTED": ("Rejected", "বাতিল"), "ENROLLED": ("Enrolled", "ভর্তি সম্পন্ন"), "WITHDRAWN": ("Withdrawn", "প্রত্যাহৃত")},
  "actions": {"SHORTLISTED": ("Shortlist", "সংক্ষিপ্ত তালিকায় নিন"), "WAITLISTED": ("Waitlist", "অপেক্ষমাণ রাখুন"), "OFFERED": ("Offer a seat", "আসন প্রস্তাব"),
              "ACCEPTED": ("Mark offer accepted", "প্রস্তাব গৃহীত"), "REJECTED": ("Reject", "বাতিল"), "WITHDRAWN": ("Withdraw", "প্রত্যাহার")},
  "checklist": ("Document checklist", "কাগজপত্রের তালিকা"), "required": ("Required", "আবশ্যক"), "verify": ("Verify", "যাচাই"), "rejectDoc": ("Reject", "বাতিল"), "reset": ("Undo", "ফিরিয়ে নিন"),
  "upload": ("Attach file", "ফাইল যুক্ত"), "viewFile": ("View file", "ফাইল দেখুন"),
  "docKinds": {"BIRTH_CERTIFICATE": ("Birth certificate", "জন্ম নিবন্ধন সনদ"), "PHOTO": ("Photograph", "ছবি"), "PREVIOUS_RESULT": ("Previous result / report card", "পূর্ববর্তী ফলাফল"),
               "TRANSFER_CERTIFICATE": ("Transfer certificate", "ছাড়পত্র (টিসি)"), "GUARDIAN_NID": ("Guardian’s NID", "অভিভাবকের এনআইডি"), "OTHER": ("Other", "অন্যান্য")},
  "docStatuses": {"PENDING": ("Pending", "অপেক্ষমাণ"), "VERIFIED": ("Verified", "যাচাইকৃত"), "REJECTED": ("Rejected", "বাতিল")},
  "docsProgress": ("{verified}/{required} required verified", "{required}টির মধ্যে {verified}টি যাচাইকৃত"),
  "history": ("History", "ইতিহাস"), "note": ("Note", "নোট"), "noteHint": ("Recorded in the application history.", "আবেদনের ইতিহাসে সংরক্ষিত হবে।"),
  "convert": ("Enrol as student", "শিক্ষার্থী হিসেবে ভর্তি"), "convertTitle": ("Enrol {name}", "{name} কে ভর্তি করুন"),
  "convertImpact1": ("Creates an active student record and a {klass} enrollment", "একটি সক্রিয় শিক্ষার্থী রেকর্ড ও {klass} এ ভর্তি তৈরি হবে"),
  "convertImpact2": ("Links the guardian by mobile number (existing guardians are reused)", "মোবাইল নম্বর দিয়ে অভিভাবক যুক্ত হবে (আগের অভিভাবক থাকলে সেটিই)"),
  "convertImpact3": ("Can only happen once — repeating it opens the same student", "একবারই হবে — আবার করলে একই শিক্ষার্থী খুলবে"),
  "convertBlocked": ("Verify all required documents and mark the offer accepted to enrol.", "ভর্তির জন্য সব আবশ্যক কাগজ যাচাই করুন এবং প্রস্তাব গৃহীত চিহ্নিত করুন।"),
  "section": ("Section", "শাখা"), "roll": ("Roll (optional)", "রোল (ঐচ্ছিক)"), "admissionDate": ("Admission date", "ভর্তির তারিখ"),
  "enrolled": ("Enrolled as {studentNo}", "{studentNo} হিসেবে ভর্তি সম্পন্ন"), "openStudent": ("Open student record", "শিক্ষার্থীর রেকর্ড"),
  "none": ("No applications match.", "কোনো আবেদন নেই।"), "onlineLink": ("Online application form", "অনলাইন আবেদন ফরম"),
  "copyLink": ("Copy link", "লিংক কপি"), "copied": ("Link copied", "লিংক কপি হয়েছে"),
}
M["timetable"] = {
  "title": ("Class routine", "ক্লাস রুটিন"), "section": ("Class & section", "শ্রেণি ও শাখা"), "mine": ("My routine", "আমার রুটিন"),
  "period": ("Period", "পিরিয়ড"), "break": ("Break", "বিরতি"), "subject": ("Subject", "বিষয়"), "teacher": ("Teacher", "শিক্ষক"), "room": ("Room", "কক্ষ"),
  "noTeacher": ("No teacher", "শিক্ষক নেই"), "noRoom": ("No room", "কক্ষ নেই"), "editCell": ("{day}, period {period}", "{day}, {period} নং পিরিয়ড"),
  "clear": ("Clear slot", "স্লট খালি করুন"), "empty": ("Free", "ফাঁকা"), "conflicts": ("Conflicts", "দ্বন্দ্ব"),
  "conflictKinds": {"SECTION_BUSY": ("Section already has a class: {what}", "শাখায় ইতিমধ্যে ক্লাস আছে: {what}"),
                    "TEACHER_BUSY": ("Teacher is busy with {what}", "শিক্ষক এই সময় {what} এ ব্যস্ত"),
                    "ROOM_BUSY": ("Room is booked by {what}", "কক্ষটি {what} এর জন্য বুকড")},
  "noConflicts": ("No conflicts", "কোনো দ্বন্দ্ব নেই"), "checking": ("Checking…", "যাচাই হচ্ছে…"),
  "pickSection": ("Choose a section to see its routine.", "রুটিন দেখতে একটি শাখা বেছে নিন।"), "noPeriods": ("Set up the bell schedule first.", "প্রথমে ঘণ্টার সময়সূচি ঠিক করুন।"),
  "bells": ("Bell schedule", "ঘণ্টার সময়সূচি"), "start": ("Start", "শুরু"), "end": ("End", "শেষ"), "isBreak": ("Break", "বিরতি"), "addPeriod": ("Add period", "পিরিয়ড যোগ"),
  "rooms": ("Rooms", "কক্ষ"), "addRoom": ("Add room", "কক্ষ যোগ"), "capacity": ("Capacity", "ধারণক্ষমতা"),
  "noRoutine": ("No classes scheduled.", "কোনো ক্লাস নির্ধারিত নেই।"),
  "days": WEEKDAYS, "daysShort": WEEKDAYS_SHORT,
}
M["notices"] = {
  "title": ("Notices", "নোটিশ"), "new": ("New notice", "নতুন নোটিশ"), "titleField": ("Title", "শিরোনাম"), "body": ("Message", "বার্তা"),
  "audience": ("Who should see it", "কারা দেখবে"), "audiences": {"EVERYONE": ("Everyone", "সবাই"), "STAFF": ("Staff only", "শুধু কর্মী"), "STUDENTS": ("Students", "শিক্ষার্থী"), "GUARDIANS": ("Guardians", "অভিভাবক")},
  "class": ("Class (optional)", "শ্রেণি (ঐচ্ছিক)"), "section": ("Section (optional)", "শাখা (ঐচ্ছিক)"), "allClasses": ("All classes", "সব শ্রেণি"), "allSections": ("All sections", "সব শাখা"),
  "pinned": ("Pin to top", "উপরে পিন"), "expires": ("Show until (optional)", "যে তারিখ পর্যন্ত দেখাবে (ঐচ্ছিক)"), "publish": ("Publish & notify", "প্রকাশ ও জানান"),
  "published": ("Published to {count} people", "{count} জনকে জানানো হয়েছে"), "recipients": ("{count} notified", "{count} জনকে জানানো হয়েছে"),
  "none": ("No notices right now.", "এখন কোনো নোটিশ নেই।"), "by": ("By {name}", "{name}"), "pinnedBadge": ("Pinned", "পিন করা"),
}
M["notifications"] = {
  "title": ("Notifications", "বিজ্ঞপ্তি"), "markAll": ("Mark all read", "সব পড়া হয়েছে"), "empty": ("You’re all caught up.", "নতুন কোনো বিজ্ঞপ্তি নেই।"),
  "unread": ("unread", "অপঠিত"), "unreadLabel": ("Notifications, {count} unread", "বিজ্ঞপ্তি, {count}টি অপঠিত"),
}
M["portal"] = {
  "hello": ("Hello, {name}", "শুভেচ্ছা, {name}"), "child": ("Student", "শিক্ষার্থী"), "switchChild": ("Switch child", "সন্তান পরিবর্তন"),
  "noChildren": ("No student is linked to your login yet. Please contact the school office.", "আপনার লগইনের সাথে এখনো কোনো শিক্ষার্থী যুক্ত নয়। প্রতিষ্ঠানের অফিসে যোগাযোগ করুন।"),
  "today": ("Today", "আজ"), "todayClasses": ("Today’s classes", "আজকের ক্লাস"), "noClassesToday": ("No classes today.", "আজ কোনো ক্লাস নেই।"),
  "attendanceMonth": ("Attendance this month", "এই মাসের হাজিরা"), "todayStatus": ("Today: {status}", "আজ: {status}"), "notMarked": ("not marked yet", "এখনো নেওয়া হয়নি"),
  "dues": ("Fees due", "বকেয়া ফি"), "nextDue": ("Next due {date}", "পরবর্তী শেষ তারিখ {date}"), "noDues": ("Nothing due", "কোনো বকেয়া নেই"),
  "latestResult": ("Latest result", "সর্বশেষ ফলাফল"), "noResults": ("No published results yet.", "এখনো কোনো প্রকাশিত ফলাফল নেই।"),
  "viewAll": ("View all", "সব দেখুন"), "recentNotices": ("Latest notices", "সাম্প্রতিক নোটিশ"),
  "present": ("Present", "উপস্থিত"), "absent": ("Absent", "অনুপস্থিত"), "late": ("Late", "দেরি"), "excused": ("Excused", "ছুটি"), "rate": ("Attendance", "হাজিরা"),
  "letters": {"PRESENT": ("P", "উ"), "LATE": ("L", "দে"), "ABSENT": ("A", "অ"), "EXCUSED": ("E", "ছু")},
  "prevMonth": ("Previous month", "আগের মাস"), "nextMonth": ("Next month", "পরের মাস"), "legend": ("Legend", "চিহ্ন"),
  "invoices": ("Invoices", "ইনভয়েস"), "payments": ("Payments & receipts", "পেমেন্ট ও রসিদ"), "receipt": ("Receipt", "রসিদ"), "viewReceipt": ("View receipt", "রসিদ দেখুন"),
  "position": ("Position {rank}", "মেধাক্রম {rank}"), "gpa": ("GPA {gpa}", "জিপিএ {gpa}"), "subjects": ("Subjects", "বিষয়"), "marks": ("Marks", "নম্বর"), "grade": ("Grade", "গ্রেড"),
  "revised": ("Revised", "সংশোধিত"), "publishedOn": ("Published {date}", "প্রকাশ {date}"), "transcript": ("Mark sheet", "নম্বরপত্র"),
}
M["apply"] = {
  "title": ("Apply for admission", "ভর্তির আবেদন"), "intro": ("Fill in the form. You’ll get an application number to track progress.", "ফরমটি পূরণ করুন। অগ্রগতি জানতে একটি আবেদন নম্বর পাবেন।"),
  "institution": ("Institution", "প্রতিষ্ঠান"), "submit": ("Submit application", "আবেদন জমা দিন"), "submitting": ("Submitting…", "জমা হচ্ছে…"),
  "done": ("Application received", "আবেদন গৃহীত হয়েছে"), "doneHint": ("Keep this number. Use it with the guardian’s mobile to check status.", "নম্বরটি সংরক্ষণ করুন। অভিভাবকের মোবাইলসহ অবস্থা যাচাই করতে লাগবে।"),
  "checkTitle": ("Check application status", "আবেদনের অবস্থা দেখুন"), "check": ("Check", "দেখুন"), "notFound": ("No application matches that number and mobile.", "এই নম্বর ও মোবাইলে কোনো আবেদন পাওয়া যায়নি।"),
  "status": ("{name}’s application for {klass}: {status}", "{klass} এর জন্য {name} এর আবেদন: {status}"), "closed": ("Admissions aren’t open here.", "এখানে ভর্তি চলছে না।"),
  "privacy": ("Your information is used only for this admission.", "আপনার তথ্য শুধু এই ভর্তির জন্য ব্যবহৃত হবে।"),
}

# ── Phase 7: portal results, period attendance, absence alerts, server PDFs & exports ──
M["portal"].update({
  "roll": ("Roll {roll}", "রোল {roll}"), "passed": ("Passed", "উত্তীর্ণ"), "failed": ("Failed", "অনুত্তীর্ণ"),
  "positionLabel": ("Position", "মেধাক্রম"), "gp": ("GP", "জিপি"), "optional": ("4th subject", "৪র্থ বিষয়"),
  "componentFailed": ("below pass marks", "পাস নম্বরের নিচে"), "gradingScale": ("Grading scale", "গ্রেডিং স্কেল"),
  "downloadTranscript": ("Download mark sheet (PDF)", "নম্বরপত্র ডাউনলোড (PDF)"),
})
M.setdefault("finance", {}).update({"printReceipt": ("Print", "প্রিন্ট"), "downloadPdf": ("Download PDF", "PDF ডাউনলোড")})
M.setdefault("transcript", {}).update({"print": ("Print", "প্রিন্ট"), "downloadPdf": ("Download PDF", "PDF ডাউনলোড")})
M.setdefault("attendance", {}).update({
  "mode": ("Attendance type", "হাজিরার ধরন"), "byPeriod": ("Subject / period", "বিষয় / পিরিয়ড"),
  "pickPeriod": ("Pick a period from today’s routine to take subject attendance.", "বিষয়ভিত্তিক হাজিরা নিতে আজকের রুটিন থেকে একটি পিরিয়ড বেছে নিন।"),
  "periods": ("Today’s periods", "আজকের পিরিয়ড"), "periodShort": ("P", "পি"), "period": ("Period", "পিরিয়ড"), "you": ("You", "আপনি"),
  "viewOnly": ("view only", "শুধু দেখা"), "noTimetable": ("No routine for this section on this day.", "এই দিনে এই শাখার কোনো রুটিন নেই।"),
  "extraTaken": ("Also taken", "আরও নেওয়া হয়েছে"), "otherPeriod": ("Another period (substitution / extra class)", "অন্য পিরিয়ড (বদলি / অতিরিক্ত ক্লাস)"),
  "guardiansAlerted": ("Guardians of absent students are being notified.", "অনুপস্থিত শিক্ষার্থীদের অভিভাবকদের জানানো হচ্ছে।"),
})
M.setdefault("institution", {}).update({
  "policies": ("Notification policies", "বিজ্ঞপ্তি নীতিমালা"), "policySaved": ("Policy updated", "নীতিমালা হালনাগাদ হয়েছে"),
  "absenceAlerts": ("Alert guardians when a student is absent", "শিক্ষার্থী অনুপস্থিত হলে অভিভাবককে জানান"),
  "absenceAlertsHint": ("When a daily roll call is submitted, linked guardians of absent students get an in-app notification and an SMS / e-mail. Each absence is sent once.", "দৈনিক হাজিরা জমা দিলে অনুপস্থিত শিক্ষার্থীর সংযুক্ত অভিভাবক অ্যাপে বিজ্ঞপ্তি ও এসএমএস / ই-মেইল পাবেন। প্রতিটি অনুপস্থিতি একবারই পাঠানো হয়।"),
  "ownerOnly": ("Only the account owner can change this.", "শুধু অ্যাকাউন্ট মালিক এটি পরিবর্তন করতে পারেন।"),
})
M.setdefault("reports", {}).update({
  "pdf": ("PDF", "PDF"), "csv": ("CSV", "CSV"), "background": ("Export in background", "ব্যাকগ্রাউন্ডে এক্সপোর্ট"),
  "backgroundCsv": ("Large CSV", "বড় CSV"), "backgroundPdf": ("Large PDF", "বড় PDF"),
  "queued": ("Export started", "এক্সপোর্ট শুরু হয়েছে"), "queuedHint": ("It’ll appear under “Your exports” when ready.", "প্রস্তুত হলে “আপনার এক্সপোর্ট” অংশে দেখা যাবে।"),
  "exportsTitle": ("Your exports", "আপনার এক্সপোর্ট"), "download": ("Download", "ডাউনলোড"),
  "status": {"QUEUED": ("Queued", "অপেক্ষমাণ"), "RUNNING": ("Preparing", "প্রস্তুত হচ্ছে"), "READY": ("Ready", "প্রস্তুত"), "FAILED": ("Failed", "ব্যর্থ"), "EXPIRED": ("Expired", "মেয়াদোত্তীর্ণ")},
  "auditHint": ("Every export is recorded in the audit log. Large exports are prepared in the background.", "প্রতিটি এক্সপোর্ট অডিট লগে সংরক্ষিত হয়। বড় এক্সপোর্ট ব্যাকগ্রাউন্ডে প্রস্তুত হয়।"),
})

# ── Phase 8: bell schedule & rooms, invitations, portal payments, SMS / push policies ──
M["nav"]["timetableSetup"] = ("Bell schedule & rooms", "ঘণ্টা সূচি ও কক্ষ")
M["ttSetup"] = {
  "title": ("Bell schedule & rooms", "ঘণ্টা সূচি ও কক্ষ"),
  "description": ("Periods and rooms used by the timetable builder. Changes apply immediately.", "রুটিন তৈরিতে ব্যবহৃত পিরিয়ড ও কক্ষ। পরিবর্তন সঙ্গে সঙ্গে কার্যকর হয়।"),
  "bellSchedule": ("Bell schedule", "ঘণ্টা সূচি"), "save": ("Save", "সংরক্ষণ"), "discard": ("Discard", "বাতিল"), "saved": ("Bell schedule saved", "ঘণ্টা সূচি সংরক্ষিত"),
  "noPeriods": ("No periods yet — add the first one.", "এখনো কোনো পিরিয়ড নেই — প্রথমটি যোগ করুন।"), "periodN": ("Period {n}", "পিরিয়ড {n}"),
  "label": ("Label", "নাম"), "labelPlaceholder": ("Label (optional)", "নাম (ঐচ্ছিক)"), "breakPlaceholder": ("e.g. Tiffin break", "যেমন টিফিন বিরতি"),
  "start": ("Period {n} start", "পিরিয়ড {n} শুরু"), "end": ("Period {n} end", "পিরিয়ড {n} শেষ"), "break": ("Break", "বিরতি"), "breakN": ("Period {n} is a break", "পিরিয়ড {n} বিরতি"),
  "moveUp": ("Move up", "উপরে নিন"), "moveDown": ("Move down", "নিচে নিন"), "remove": ("Remove period {n}", "পিরিয়ড {n} সরান"), "addPeriod": ("Add period", "পিরিয়ড যোগ করুন"),
  "endBeforeStart": ("Period {n} ends before it starts.", "পিরিয়ড {n} শুরুর আগেই শেষ হচ্ছে।"), "overlaps": ("Period {n} starts before period {prev} ends.", "পিরিয়ড {prev} শেষ হওয়ার আগেই পিরিয়ড {n} শুরু হচ্ছে।"),
  "scheduleHint": ("Period numbers follow the order of the rows. A period that still has classes in the routine can't be removed or turned into a break — move those classes first.", "সারির ক্রম অনুযায়ী পিরিয়ড নম্বর হয়। রুটিনে ক্লাস থাকা পিরিয়ড সরানো বা বিরতি করা যায় না — আগে ক্লাসগুলো সরান।"),
  "rooms": ("Rooms", "কক্ষ"), "addRoom": ("Add room", "কক্ষ যোগ করুন"), "editRoom": ("Edit room {code}", "কক্ষ {code} সম্পাদনা"), "activeRoom": ("Room {code} active", "কক্ষ {code} সক্রিয়"),
  "noRooms": ("No rooms yet.", "এখনো কোনো কক্ষ নেই।"), "inactive": ("Inactive", "নিষ্ক্রিয়"), "seats": ("{n} seats", "{n} আসন"), "bookings": ("{n} routine slots", "রুটিনে {n}টি"),
  "roomSaved": ("Room saved", "কক্ষ সংরক্ষিত"), "roomDeactivated": ("Room deactivated — it can't be booked any more", "কক্ষ নিষ্ক্রিয় — আর বরাদ্দ করা যাবে না"), "roomActivated": ("Room activated", "কক্ষ সক্রিয়"),
  "campus": ("Campus", "ক্যাম্পাস"), "code": ("Room no.", "কক্ষ নং"), "name": ("Name", "নাম"), "type": ("Type", "ধরন"), "capacity": ("Capacity", "ধারণক্ষমতা"), "cancel": ("Cancel", "বাতিল"),
  "types": {"CLASSROOM": ("Classroom", "শ্রেণিকক্ষ"), "LAB": ("Laboratory", "ল্যাবরেটরি"), "LIBRARY": ("Library", "গ্রন্থাগার"), "HALL": ("Hall", "হলরুম"), "OFFICE": ("Office", "অফিস"), "OTHER": ("Other", "অন্যান্য")},
}
M["invites"] = {
  "tab": ("Portal access", "পোর্টাল অ্যাক্সেস"), "title": ("Student & guardian portal logins", "শিক্ষার্থী ও অভিভাবকের পোর্টাল লগইন"),
  "hint": ("Send a single-use link so they can create (or connect) their own login. Links expire after 7 days.", "একবার ব্যবহারযোগ্য লিংক পাঠান যাতে তারা নিজেদের লগইন তৈরি (বা যুক্ত) করতে পারেন। লিংক ৭ দিনে মেয়াদোত্তীর্ণ হয়।"),
  "student": ("Student", "শিক্ষার্থী"), "guardian": ("Guardian", "অভিভাবক"), "hasLogin": ("Has login", "লগইন আছে"), "noLogin": ("No login", "লগইন নেই"),
  "pending": ("Invited · until {date}", "আমন্ত্রিত · {date} পর্যন্ত"), "status": {"USED": ("Used", "ব্যবহৃত"), "REVOKED": ("Cancelled", "বাতিল"), "EXPIRED": ("Expired", "মেয়াদোত্তীর্ণ"), "OPEN": ("Open", "খোলা")},
  "alsoEmail": ("Also e-mail", "ই-মেইলেও পাঠান"), "invite": ("Invite", "আমন্ত্রণ"), "newLink": ("New link", "নতুন লিংক"), "revoke": ("Cancel link", "লিংক বাতিল"), "revoked": ("Invitation cancelled", "আমন্ত্রণ বাতিল হয়েছে"),
  "issuedTitle": ("Invitation link for {name}", "{name} এর আমন্ত্রণ লিংক"), "issuedHint": ("Share it privately (SMS, WhatsApp, printed slip). Valid once, until {date}.", "গোপনে পাঠান (এসএমএস, হোয়াটসঅ্যাপ, ছাপা স্লিপ)। একবারই ব্যবহারযোগ্য, {date} পর্যন্ত।"),
  "link": ("Invitation link", "আমন্ত্রণ লিংক"), "copy": ("Copy", "কপি"), "copied": ("Copied", "কপি হয়েছে"), "emailed": ("Also sent by e-mail.", "ই-মেইলেও পাঠানো হয়েছে।"),
  "onceOnly": ("This link is shown only now. If it's lost, create a new one — the old link stops working.", "এই লিংক শুধু এখনই দেখানো হচ্ছে। হারালে নতুন লিংক তৈরি করুন — পুরোনোটি আর কাজ করবে না।"), "done": ("Done", "সম্পন্ন"),
  "checking": ("Checking your invitation…", "আপনার আমন্ত্রণ যাচাই হচ্ছে…"), "badLink": ("This invitation link isn't valid.", "এই আমন্ত্রণ লিংকটি সঠিক নয়।"),
  "dead": {"EXPIRED": ("This invitation has expired", "এই আমন্ত্রণের মেয়াদ শেষ"), "USED": ("This invitation was already used", "এই আমন্ত্রণ ইতোমধ্যে ব্যবহৃত"), "REVOKED": ("This invitation was cancelled", "এই আমন্ত্রণ বাতিল করা হয়েছে")},
  "askSchool": ("Ask {school} for a new link.", "নতুন লিংকের জন্য {school} এ যোগাযোগ করুন।"),
  "welcomeStudent": ("Welcome, {name}", "স্বাগতম, {name}"), "welcomeGuardian": ("Welcome, {name}", "স্বাগতম, {name}"),
  "intro": ("Set up your login to see your routine, attendance, results and fees.", "রুটিন, হাজিরা, ফলাফল ও ফি দেখতে আপনার লগইন তৈরি করুন।"),
  "forChildren": ("You'll be able to follow: {children}.", "আপনি দেখতে পারবেন: {children}।"),
  "newAccount": ("Create a login", "নতুন লগইন"), "existingAccount": ("I already have one", "আমার আগে থেকেই আছে"),
  "fullName": ("Your full name", "আপনার পূর্ণ নাম"), "newPassword": ("Choose a password", "পাসওয়ার্ড দিন"), "passwordHint": ("At least 10 characters.", "কমপক্ষে ১০ অক্ষর।"),
  "createAndLink": ("Create login & continue", "লগইন তৈরি করে এগিয়ে যান"), "signInAndLink": ("Sign in & connect", "সাইন ইন করে যুক্ত করুন"), "failed": ("Couldn't accept the invitation.", "আমন্ত্রণ গ্রহণ করা যায়নি।"),
}
M["portal"].update({"payNow": ("Pay now", "এখনই পরিশোধ")})
M["payment"] = {
  "title": ("Online payment", "অনলাইন পেমেন্ট"), "missing": ("Payment not found.", "পেমেন্ট পাওয়া যায়নি।"),
  "confirmed": ("Payment confirmed", "পেমেন্ট নিশ্চিত হয়েছে"), "confirmedHint": ("The payment provider confirmed it. Receipt {receipt} is ready.", "পেমেন্ট প্রদানকারী নিশ্চিত করেছে। রসিদ {receipt} প্রস্তুত।"),
  "pending": ("Waiting for confirmation", "নিশ্চিতকরণের অপেক্ষায়"),
  "pendingHint": ("We record a payment only when the payment provider confirms it to us directly — returning to this page isn't enough. This usually takes a few seconds.", "পেমেন্ট প্রদানকারী সরাসরি আমাদের নিশ্চিত করলেই পেমেন্ট রেকর্ড হয় — এই পাতায় ফেরা যথেষ্ট নয়। সাধারণত কয়েক সেকেন্ড লাগে।"),
  "failed": ("Payment not completed", "পেমেন্ট সম্পন্ন হয়নি"), "failedHint": ("No money was recorded. You can try again from Fees.", "কোনো টাকা রেকর্ড হয়নি। ফি পাতা থেকে আবার চেষ্টা করুন।"),
  "viewReceipt": ("View receipt", "রসিদ দেখুন"), "downloadReceipt": ("Download PDF", "PDF ডাউনলোড"), "backToFees": ("Back to fees", "ফি পাতায় ফিরুন"),
}
M["institution"].update({
  "policy": {
    "notifyGuardianOnAbsence": {"label": ("Alert guardians when a student is absent", "শিক্ষার্থী অনুপস্থিত হলে অভিভাবককে জানান"),
      "hint": ("After a daily roll call is submitted, linked guardians of absent students get an in-app notification, SMS, e-mail and push. Each absence is sent once.", "দৈনিক হাজিরা জমার পর অনুপস্থিত শিক্ষার্থীর সংযুক্ত অভিভাবক অ্যাপ বিজ্ঞপ্তি, এসএমএস, ই-মেইল ও পুশ পাবেন। প্রতিটি অনুপস্থিতি একবারই পাঠানো হয়।")},
    "smsAnnouncements": {"label": ("Text notices by SMS", "নোটিশ এসএমএসে পাঠান"),
      "hint": ("Recipients with a mobile number get an SMS with the notice title (the full text stays in the app). SMS costs money.", "মোবাইল নম্বর থাকা প্রাপকেরা নোটিশের শিরোনাম এসএমএসে পাবেন (পূর্ণ লেখা অ্যাপে থাকবে)। এসএমএসে খরচ হয়।")},
    "pushNotifications": {"label": ("Push notifications", "পুশ নোটিফিকেশন"),
      "hint": ("Send notices and absence alerts to the phones and browsers people registered.", "নিবন্ধিত ফোন ও ব্রাউজারে নোটিশ ও অনুপস্থিতির সতর্কবার্তা পাঠান।")},
  },
})

# ── Phase 9: SaaS platform console (/platform) ──
M["nav"].update({
  "platformDashboard": ("Overview", "সারসংক্ষেপ"), "platformTenants": ("Tenants", "টেন্যান্ট"), "platformPlans": ("Plans", "প্ল্যান"),
  "platformSubscriptions": ("Subscriptions & invoices", "সাবস্ক্রিপশন ও ইনভয়েস"), "platformSupport": ("Support access", "সাপোর্ট অ্যাক্সেস"), "platformAudit": ("Audit log", "অডিট লগ"),
})
M["group"].update({"platform": ("Platform", "প্ল্যাটফর্ম"), "platformBilling": ("SaaS billing", "SaaS বিলিং")})
M["auth"].update({
  "platformConsole": ("Platform console", "প্ল্যাটফর্ম কনসোল"),
  "platformConsoleHint": ("Manage tenants, plans, billing and support", "টেন্যান্ট, প্ল্যান, বিলিং ও সাপোর্ট পরিচালনা"),
})
M["platform"] = {
  "console": ("Platform console", "প্ল্যাটফর্ম কনসোল"), "consoleHint": ("SaaS administration", "SaaS প্রশাসন"),
  "noAccess": ("The platform console is only for ShikkhaDesk platform staff.", "প্ল্যাটফর্ম কনসোল শুধু ShikkhaDesk প্ল্যাটফর্ম কর্মীদের জন্য।"),
  "status": {
    "tenant": {"TRIAL": ("Trial", "ট্রায়াল"), "ACTIVE": ("Active", "সক্রিয়"), "GRACE": ("Grace period", "গ্রেস পিরিয়ড"), "SUSPENDED": ("Suspended", "স্থগিত"), "ARCHIVED": ("Archived", "আর্কাইভকৃত")},
    "subscription": {"TRIALING": ("Trialing", "ট্রায়াল চলছে"), "ACTIVE": ("Active", "সক্রিয়"), "PAST_DUE": ("Past due", "বকেয়া"), "GRACE": ("Grace", "গ্রেস"), "CANCELED": ("Canceled", "বাতিল"), "EXPIRED": ("Expired", "মেয়াদোত্তীর্ণ")},
    "invoice": {"DRAFT": ("Draft", "খসড়া"), "OPEN": ("Open", "খোলা"), "PAID": ("Paid", "পরিশোধিত"), "VOID": ("Void", "বাতিল"), "UNCOLLECTIBLE": ("Uncollectible", "অনাদায়যোগ্য")},
    "support": {"PENDING": ("Pending", "অপেক্ষমাণ"), "ACTIVE": ("Active", "সক্রিয়"), "DENIED": ("Denied", "প্রত্যাখ্যাত"), "REVOKED": ("Revoked", "প্রত্যাহৃত"), "EXPIRED": ("Expired", "মেয়াদোত্তীর্ণ")},
  },
  "dashboard": {
    "title": ("Platform overview", "প্ল্যাটফর্ম সারসংক্ষেপ"), "description": ("Every tenant, subscription and platform event at a glance.", "সব টেন্যান্ট, সাবস্ক্রিপশন ও প্ল্যাটফর্ম ঘটনা এক নজরে।"),
    "tenants": ("Tenants", "টেন্যান্ট"), "activeStudents": ("Active students", "সক্রিয় শিক্ষার্থী"), "institutions": ("{n} institutions", "{n}টি প্রতিষ্ঠান"),
    "mrr": ("Monthly recurring revenue", "মাসিক পুনরাবৃত্ত আয়"), "mrrHint": ("Paying subscriptions, yearly ÷ 12", "পরিশোধিত সাবস্ক্রিপশন, বার্ষিক ÷ ১২"),
    "openInvoices": ("Open SaaS invoices", "খোলা SaaS ইনভয়েস"), "byPlan": ("Live subscriptions by plan", "প্ল্যান অনুযায়ী চলমান সাবস্ক্রিপশন"),
    "trialsEnding": ("{n} trials end in the next 14 days", "আগামী ১৪ দিনে {n}টি ট্রায়াল শেষ"), "pendingSupport": ("{n} support requests waiting", "{n}টি সাপোর্ট অনুরোধ অপেক্ষমাণ"),
    "recent": ("Recent platform events", "সাম্প্রতিক প্ল্যাটফর্ম ঘটনা"), "allEvents": ("Full audit log", "সম্পূর্ণ অডিট লগ"),
  },
  "tenants": {
    "title": ("Tenants", "টেন্যান্ট"), "description": ("Schools and colleges on ShikkhaDesk (FR-010).", "ShikkhaDesk-এ থাকা স্কুল ও কলেজ (FR-010)।"),
    "create": ("Create tenant", "টেন্যান্ট তৈরি"), "search": ("Search name or subdomain", "নাম বা সাবডোমেইন খুঁজুন"), "statusFilter": ("Status", "অবস্থা"),
    "allStatuses": ("All statuses", "সব অবস্থা"), "none": ("No tenants match.", "কোনো টেন্যান্ট মেলেনি।"), "open": ("Open {name}", "{name} খুলুন"),
    "col": {"name": ("Tenant", "টেন্যান্ট"), "institutions": ("Institutions", "প্রতিষ্ঠান"), "students": ("Active students", "সক্রিয় শিক্ষার্থী"), "plan": ("Plan", "প্ল্যান"), "status": ("Status", "অবস্থা"), "created": ("Created", "তৈরি")},
  },
  "wizard": {
    "title": ("Create tenant", "টেন্যান্ট তৈরি"), "step": ("Step {n} of {of}", "ধাপ {n}/{of}"),
    "steps": {"0": ("School & plan", "প্রতিষ্ঠান ও প্ল্যান"), "1": ("First institution & campus", "প্রথম প্রতিষ্ঠান ও ক্যাম্পাস"), "2": ("Owner account", "মালিকের অ্যাকাউন্ট")},
    "schoolName": ("Tenant (organisation) name", "টেন্যান্টের (প্রতিষ্ঠানের) নাম"), "subdomain": ("Subdomain", "সাবডোমেইন"), "plan": ("Plan", "প্ল্যান"), "language": ("Default language", "ডিফল্ট ভাষা"),
    "trialHint": ("New tenants start with a 30-day trial of the chosen plan.", "নতুন টেন্যান্ট নির্বাচিত প্ল্যানের ৩০ দিনের ট্রায়াল দিয়ে শুরু হয়।"),
    "withInstitution": ("Also create the first institution and campus", "প্রথম প্রতিষ্ঠান ও ক্যাম্পাসও তৈরি করুন"),
    "instCode": ("Institution code", "প্রতিষ্ঠান কোড"), "instType": ("Type", "ধরন"), "instName": ("Institution name", "প্রতিষ্ঠানের নাম"), "instNameBn": ("Name in Bangla", "বাংলায় নাম"),
    "campusCode": ("Campus code", "ক্যাম্পাস কোড"), "campusName": ("Campus name", "ক্যাম্পাসের নাম"),
    "ownerName": ("Owner's full name", "মালিকের পূর্ণ নাম"), "ownerId": ("Owner's e-mail or mobile", "মালিকের ই-মেইল বা মোবাইল"),
    "issueTemp": ("Create a one-time temporary password", "এককালীন অস্থায়ী পাসওয়ার্ড তৈরি করুন"),
    "issueTempHint": ("For a NEW account: the owner can sign in at once. Shown only on the next screen. Existing accounts keep their password.", "নতুন অ্যাকাউন্টের জন্য: মালিক সঙ্গে সঙ্গে সাইন ইন করতে পারবেন। শুধু পরের পর্দায় দেখানো হবে। পুরোনো অ্যাকাউন্টের পাসওয়ার্ড অপরিবর্তিত থাকে।"),
    "back": ("Back", "পেছনে"), "next": ("Next", "পরবর্তী"), "create": ("Create tenant", "টেন্যান্ট তৈরি"), "close": ("Close", "বন্ধ"), "openTenant": ("Open tenant", "টেন্যান্ট খুলুন"),
    "doneTitle": ("Tenant created", "টেন্যান্ট তৈরি হয়েছে"), "doneHint": ("The tenant, its roles, trial subscription and owner were created together.", "টেন্যান্ট, এর ভূমিকাসমূহ, ট্রায়াল সাবস্ক্রিপশন ও মালিক একসাথে তৈরি হয়েছে।"),
    "tempPassword": ("Owner's temporary password", "মালিকের অস্থায়ী পাসওয়ার্ড"),
    "tempOnce": ("Copy it now and share it privately — it can't be shown again.", "এখনই কপি করে গোপনে পাঠান — এটি আর দেখানো যাবে না।"),
    "existingOwner": ("The owner already had a ShikkhaDesk account and can sign in with it.", "মালিকের আগে থেকেই ShikkhaDesk অ্যাকাউন্ট ছিল; সেটি দিয়েই সাইন ইন করবেন।"),
    "invitedOwner": ("The owner was invited; they need a password set before signing in.", "মালিককে আমন্ত্রণ জানানো হয়েছে; সাইন ইনের আগে পাসওয়ার্ড সেট করতে হবে।"),
  },
  "detail": {
    "back": ("Tenants", "টেন্যান্ট"), "students": ("Active students", "সক্রিয় শিক্ষার্থী"), "members": ("Members", "সদস্য"), "institutions": ("Institutions", "প্রতিষ্ঠান"), "created": ("Created", "তৈরি"),
    "subscription": ("Subscription", "সাবস্ক্রিপশন"), "change": ("Change", "পরিবর্তন"), "invoice": ("Invoice", "ইনভয়েস"), "invoices": ("SaaS invoices", "SaaS ইনভয়েস"),
    "noInstitutions": ("No institutions yet.", "এখনো কোনো প্রতিষ্ঠান নেই।"), "campuses": ("{n} campuses", "{n}টি ক্যাম্পাস"),
    "statusChanged": ("Tenant status changed", "টেন্যান্টের অবস্থা পরিবর্তিত"),
    "actions": {"activate": ("Activate", "সক্রিয় করুন"), "grace": ("Start grace period", "গ্রেস পিরিয়ড শুরু"), "suspend": ("Suspend", "স্থগিত করুন"), "archive": ("Archive", "আর্কাইভ করুন")},
    "confirm": {"activate": ("Activate {name}?", "{name} সক্রিয় করবেন?"), "grace": ("Put {name} in grace?", "{name} গ্রেস পিরিয়ডে নেবেন?"), "suspend": ("Suspend {name}?", "{name} স্থগিত করবেন?"), "archive": ("Archive {name}?", "{name} আর্কাইভ করবেন?")},
    "impact": {
      "activate": ("Members regain full access.", "সদস্যরা পূর্ণ অ্যাক্সেস ফিরে পাবেন।"),
      "grace": ("The school keeps working while billing is sorted out.", "বিলিং ঠিক না হওয়া পর্যন্ত প্রতিষ্ঠান কাজ চালিয়ে যাবে।"),
      "suspend": ("Every member is signed out immediately and can't sign in; open support windows close. Data is kept.", "সব সদস্য সঙ্গে সঙ্গে সাইন আউট হবেন এবং সাইন ইন করতে পারবেন না; খোলা সাপোর্ট অ্যাক্সেস বন্ধ হবে। তথ্য সংরক্ষিত থাকবে।"),
      "archive": ("Final: the tenant can't be reactivated. Everyone is signed out; data is retained for records.", "চূড়ান্ত: টেন্যান্ট আর সক্রিয় করা যাবে না। সবাই সাইন আউট হবেন; তথ্য রেকর্ডের জন্য সংরক্ষিত থাকবে।"),
    },
    "supportTitle": ("Support access (FR-088)", "সাপোর্ট অ্যাক্সেস (FR-088)"),
    "supportLocked": ("Members and the school's own audit trail are visible only during an approved, time-limited support window. Every view is logged under the tenant.", "সদস্য ও প্রতিষ্ঠানের নিজস্ব অডিট লগ শুধু অনুমোদিত, সময়সীমিত সাপোর্ট উইন্ডোতে দেখা যায়। প্রতিটি দেখা টেন্যান্টের অধীনে লগ হয়।"),
    "supportOpen": ("Support window open until {time}. This view is logged.", "সাপোর্ট উইন্ডো {time} পর্যন্ত খোলা। এই দেখা লগ হয়েছে।"),
    "membersTitle": ("Members", "সদস্য"), "tenantAudit": ("Recent tenant events", "টেন্যান্টের সাম্প্রতিক ঘটনা"),
  },
  "subs": {
    "title": ("Subscriptions & invoices", "সাবস্ক্রিপশন ও ইনভয়েস"), "description": ("Plans in use, seats, renewals and the platform's own invoices — separate from student fees.", "চলমান প্ল্যান, আসন, নবায়ন ও প্ল্যাটফর্মের নিজস্ব ইনভয়েস — শিক্ষার্থীর ফি থেকে আলাদা।"),
    "tab": ("Subscriptions", "সাবস্ক্রিপশন"), "plan": ("Plan", "প্ল্যান"), "status": ("Status", "অবস্থা"), "renewsOn": ("Renews on", "নবায়ন"), "trialEnds": ("Trial ends", "ট্রায়াল শেষ"), "graceEnds": ("Grace ends", "গ্রেস শেষ"),
    "seats": ("Student seats", "শিক্ষার্থী আসন"), "trial": ("Trial", "ট্রায়াল"), "grace": ("Grace", "গ্রেস"), "reason": ("Reason (logged)", "কারণ (লগ হবে)"),
    "editTitle": ("Change subscription · {tenant}", "সাবস্ক্রিপশন পরিবর্তন · {tenant}"),
    "editHint": ("Changing the plan re-applies its entitlements immediately. Every change is audited with your reason.", "প্ল্যান পরিবর্তন করলে এর সুবিধাসমূহ সঙ্গে সঙ্গে প্রযোজ্য হয়। প্রতিটি পরিবর্তন কারণসহ অডিট হয়।"),
    "saved": ("Subscription updated", "সাবস্ক্রিপশন হালনাগাদ"), "save": ("Save", "সংরক্ষণ"), "cancel": ("Cancel", "বাতিল"),
    "col": {"tenant": ("Tenant", "টেন্যান্ট"), "plan": ("Plan", "প্ল্যান"), "status": ("Status", "অবস্থা"), "seats": ("Seats", "আসন"), "renewsOn": ("Renews", "নবায়ন"), "trialGrace": ("Trial / grace", "ট্রায়াল / গ্রেস")},
  },
  "invoices": {
    "tab": ("SaaS invoices", "SaaS ইনভয়েস"), "none": ("No SaaS invoices yet.", "এখনো কোনো SaaS ইনভয়েস নেই।"), "statusFilter": ("Status", "অবস্থা"), "allStatuses": ("All statuses", "সব অবস্থা"),
    "newTitle": ("New invoice · {tenant}", "নতুন ইনভয়েস · {tenant}"), "newHint": ("A SaaS invoice to the tenant for its subscription (never a student fee).", "সাবস্ক্রিপশনের জন্য টেন্যান্টকে SaaS ইনভয়েস (কখনো শিক্ষার্থীর ফি নয়)।"),
    "periodStart": ("Period from", "সময়কাল শুরু"), "periodEnd": ("Period to", "সময়কাল শেষ"), "amount": ("Amount ({currency})", "পরিমাণ ({currency})"), "tax": ("VAT / tax ({currency})", "ভ্যাট / কর ({currency})"),
    "due": ("Due date", "শেষ তারিখ"), "issueNow": ("Issue now", "এখনই ইস্যু"), "create": ("Create invoice", "ইনভয়েস তৈরি"), "cancel": ("Cancel", "বাতিল"),
    "created": ("Invoice {number} created", "ইনভয়েস {number} তৈরি হয়েছে"), "badAmount": ("Enter amounts like 12500 or 12500.50", "পরিমাণ লিখুন যেমন 12500 বা 12500.50"),
    "updated": ("Invoice {number} updated", "ইনভয়েস {number} হালনাগাদ"), "actions": ("Actions", "কার্যক্রম"),
    "action": {"issue": ("Issue", "ইস্যু"), "pay": ("Record payment", "পেমেন্ট রেকর্ড"), "void": ("Void", "বাতিল"), "uncollectible": ("Write off", "অনাদায়ী ঘোষণা")},
    "payHint": ("Enter the bank / gateway reference of the payment received.", "প্রাপ্ত পেমেন্টের ব্যাংক / গেটওয়ে রেফারেন্স লিখুন।"), "reasonHint": ("A reason is required and logged.", "কারণ আবশ্যক এবং লগ হবে।"),
    "providerRef": ("Payment reference", "পেমেন্ট রেফারেন্স"), "reason": ("Reason", "কারণ"), "paidOn": ("Paid", "পরিশোধ"),
    "col": {"number": ("Invoice", "ইনভয়েস"), "tenant": ("Tenant", "টেন্যান্ট"), "period": ("Period", "সময়কাল"), "total": ("Total", "মোট"), "due": ("Due / paid", "শেষ তারিখ / পরিশোধ"), "status": ("Status", "অবস্থা")},
  },
  "plans": {
    "title": ("Plans & entitlements", "প্ল্যান ও সুবিধা"), "description": ("What tenants can buy: price, seat limits and modules (FR-011, FR-014).", "টেন্যান্ট কী কিনতে পারে: মূল্য, আসনসীমা ও মডিউল (FR-011, FR-014)।"),
    "new": ("New plan", "নতুন প্ল্যান"), "edit": ("Edit {name}", "{name} সম্পাদনা"), "inactive": ("Not for sale", "বিক্রয়ে নেই"),
    "interval": {"MONTHLY": ("month", "মাস"), "YEARLY": ("year", "বছর")},
    "maxStudents": ("Student seats", "শিক্ষার্থী আসন"), "maxCampuses": ("Campuses", "ক্যাম্পাস"), "subscriptions": ("Subscriptions", "সাবস্ক্রিপশন"),
    "unlimited": ("Unlimited", "সীমাহীন"), "modules": ("Modules", "মডিউল"),
    "dialogHint": ("Prices are stored in minor units (paisa / cents) — never floating point.", "মূল্য ক্ষুদ্র এককে (পয়সা / সেন্ট) সংরক্ষিত হয় — কখনো দশমিক ভগ্নাংশে নয়।"),
    "code": ("Code", "কোড"), "name": ("Name", "নাম"), "price": ("Price", "মূল্য"), "currency": ("Currency", "মুদ্রা"), "billing": ("Billed per", "বিলিং"),
    "blankUnlimited": ("Leave blank for unlimited", "সীমাহীনের জন্য ফাঁকা রাখুন"), "activeForSale": ("Available for new subscriptions", "নতুন সাবস্ক্রিপশনের জন্য উপলব্ধ"),
    "applyExisting": ("Apply the new limits and modules to existing subscriptions", "নতুন সীমা ও মডিউল বিদ্যমান সাবস্ক্রিপশনেও প্রয়োগ করুন"),
    "applyExistingHint": ("Otherwise current subscribers keep what they bought until their plan changes.", "নইলে বর্তমান গ্রাহকেরা প্ল্যান পরিবর্তন না হওয়া পর্যন্ত কেনা সুবিধাই পাবেন।"),
    "applied": ("Applied to {n} subscriptions", "{n}টি সাবস্ক্রিপশনে প্রয়োগ হয়েছে"), "saved": ("Plan saved", "প্ল্যান সংরক্ষিত"),
    "badPrice": ("Enter a price like 24000 or 24000.50", "মূল্য লিখুন যেমন 24000 বা 24000.50"), "save": ("Save", "সংরক্ষণ"), "cancel": ("Cancel", "বাতিল"),
  },
  "features": {
    "attendance": ("Attendance", "হাজিরা"), "exams": ("Exams & results", "পরীক্ষা ও ফলাফল"), "fees": ("Fees", "ফি"), "timetable": ("Timetable", "রুটিন"),
    "admissions": ("Admissions", "ভর্তি"), "portals": ("Student & guardian portals", "শিক্ষার্থী ও অভিভাবক পোর্টাল"), "reports": ("Reports", "রিপোর্ট"), "exports": ("Large exports", "বড় এক্সপোর্ট"),
    "sms": ("SMS", "এসএমএস"), "push": ("Push notifications", "পুশ নোটিফিকেশন"), "api": ("API access", "API অ্যাক্সেস"), "sso": ("Single sign-on", "সিঙ্গেল সাইন-অন"),
  },
  "support": {
    "title": ("Support access", "সাপোর্ট অ্যাক্সেস"), "description": ("Time-bound, reason-logged windows into one tenant (FR-088). No impersonation; every view is audited.", "একটি টেন্যান্টে সময়সীমিত, কারণসহ লগকৃত অ্যাক্সেস (FR-088)। ছদ্মবেশ নেই; প্রতিটি দেখা অডিট হয়।"),
    "request": ("Request access", "অ্যাক্সেসের অনুরোধ"), "none": ("No support requests yet.", "এখনো কোনো সাপোর্ট অনুরোধ নেই।"),
    "requestTitle": ("Support access · {tenant}", "সাপোর্ট অ্যাক্সেস · {tenant}"),
    "requestHint": ("A super admin approves operators' requests; a super admin's own request opens at once and is recorded as self-approved.", "অপারেটরের অনুরোধ সুপার অ্যাডমিন অনুমোদন করেন; সুপার অ্যাডমিনের নিজের অনুরোধ সঙ্গে সঙ্গে খোলে এবং স্ব-অনুমোদিত হিসেবে রেকর্ড হয়।"),
    "reason": ("Reason", "কারণ"), "reasonHint": ("Ticket number and what you need to check (logged, visible to the school).", "টিকিট নম্বর ও কী দেখতে হবে (লগ হবে, প্রতিষ্ঠান দেখতে পাবে)।"),
    "duration": ("Duration", "সময়কাল"), "minutes": ("{n} minutes", "{n} মিনিট"), "hours": ("{n} hours", "{n} ঘণ্টা"),
    "submit": ("Submit request", "অনুরোধ পাঠান"), "cancel": ("Cancel", "বাতিল"), "requested": ("Request sent for approval", "অনুমোদনের জন্য অনুরোধ পাঠানো হয়েছে"), "grantedNow": ("Support window opened", "সাপোর্ট উইন্ডো খোলা হয়েছে"),
    "requestedBy": ("Requested by {name} · {time}", "{name} অনুরোধ করেছেন · {time}"), "decidedBy": ("decided by {name} · {time}", "{name} সিদ্ধান্ত দিয়েছেন · {time}"), "until": ("until {time}", "{time} পর্যন্ত"),
    "approve": ("Approve", "অনুমোদন"), "deny": ("Deny", "প্রত্যাখ্যান"), "revoke": ("Revoke", "প্রত্যাহার"), "open": ("Open tenant", "টেন্যান্ট খুলুন"),
    "done": {"approve": ("Access approved", "অ্যাক্সেস অনুমোদিত"), "deny": ("Request denied", "অনুরোধ প্রত্যাখ্যাত"), "revoke": ("Access revoked", "অ্যাক্সেস প্রত্যাহৃত")},
    "policy": ("Windows close automatically. Suspending or archiving a tenant revokes them.", "উইন্ডো নিজে থেকেই বন্ধ হয়। টেন্যান্ট স্থগিত বা আর্কাইভ করলে প্রত্যাহৃত হয়।"),
    "pickTenant": ("Which tenant?", "কোন টেন্যান্ট?"), "tenant": ("Tenant", "টেন্যান্ট"), "continue": ("Continue", "এগিয়ে যান"),
  },
  "audit": {
    "title": ("Audit log", "অডিট লগ"), "description": ("Platform-wide security and administrative events. Append-only.", "প্ল্যাটফর্মজুড়ে নিরাপত্তা ও প্রশাসনিক ঘটনা। শুধু সংযোজনযোগ্য।"),
    "scope": ("Scope", "পরিসর"), "scopeAll": ("All events", "সব ঘটনা"), "scopePlatform": ("Platform actions", "প্ল্যাটফর্ম কার্যক্রম"),
    "tenant": ("Tenant", "টেন্যান্ট"), "anyTenant": ("Any tenant", "যেকোনো টেন্যান্ট"), "actor": ("Actor", "কর্তা"), "anyActor": ("Anyone", "যে কেউ"),
    "action": ("Action contains", "কার্যক্রমে আছে"), "from": ("From", "থেকে"), "to": ("To", "পর্যন্ত"), "view": ("View", "দেখুন"),
    "actors": {"USER": ("School user", "প্রতিষ্ঠানের ব্যবহারকারী"), "PLATFORM_USER": ("Platform staff", "প্ল্যাটফর্ম কর্মী"), "SYSTEM": ("System", "সিস্টেম")},
    "pageOf": ("Page {page} of {pages} · {total} events", "পৃষ্ঠা {page}/{pages} · {total}টি ঘটনা"), "prev": ("Previous page", "আগের পৃষ্ঠা"), "next": ("Next page", "পরের পৃষ্ঠা"),
    "col": {"time": ("Time", "সময়"), "action": ("Action", "কার্যক্রম"), "actor": ("Actor", "কর্তা"), "tenant": ("Tenant", "টেন্যান্ট"), "target": ("Target", "লক্ষ্য"), "details": ("Details", "বিস্তারিত")},
  },
}

# ── Phase 10: staff edit / lifecycle / logins, teacher workspace ──
M["nav"].update({"myDashboard": ("My Dashboard", "আমার ড্যাশবোর্ড"), "myStudents": ("My Students", "আমার শিক্ষার্থী"), "classRoutine": ("Class Routine", "ক্লাস রুটিন"), "examsMarks": ("Exams & Marks Entry", "পরীক্ষা ও নম্বর এন্ট্রি")})
M["group"].update({"teaching": ("Teaching", "পাঠদান")})
M["auth"].update({
  "loginIdentifier": ("Email, mobile or employee ID", "ই-মেইল, মোবাইল বা কর্মী আইডি"), "identifierHint": ("Staff: EMP-00012@your-school", "কর্মী: EMP-00012@আপনার-স্কুল (ইংরেজিতে)"),
  "changePassword": ("Change password", "পাসওয়ার্ড পরিবর্তন"), "currentPassword": ("Current password", "বর্তমান পাসওয়ার্ড"), "newPassword": ("New password (10+ characters)", "নতুন পাসওয়ার্ড (১০+ অক্ষর)"),
  "repeatPassword": ("Repeat new password", "নতুন পাসওয়ার্ড আবার লিখুন"), "passwordMismatch": ("The passwords don’t match.", "পাসওয়ার্ড দুটি মেলেনি।"), "passwordChanged": ("Password changed", "পাসওয়ার্ড পরিবর্তিত হয়েছে"),
  "mustChangeHint": ("An administrator set your password. Choose your own to continue.", "প্রশাসক আপনার পাসওয়ার্ড দিয়েছেন। এগোতে নিজের পাসওয়ার্ড দিন।"),
  "changeHint": ("You will stay signed in here and be signed out on other devices.", "এখানে সাইন ইন থাকবেন; অন্য ডিভাইসে সাইন আউট হবেন।"), "signOutInstead": ("Sign out instead", "বরং সাইন আউট করুন"),
})
M["invites"].update({"introStaff": ("Set up your login to open your classes, routine, attendance and marks.", "আপনার ক্লাস, রুটিন, হাজিরা ও নম্বর দেখতে লগইন তৈরি করুন।")})
M.setdefault("students", {}).update({"myTitle": ("My Students", "আমার শিক্ষার্থী"), "myHint": ("Students in the classes you teach.", "আপনি যেসব ক্লাসে পড়ান তার শিক্ষার্থী।")})
M["timetable"].update({"mine": ("My Schedule", "আমার সময়সূচি")})
M.setdefault("dashboard", {}).update({
  "myClasses": ("My classes", "আমার ক্লাস"), "classTeacher": ("Class teacher", "শ্রেণি শিক্ষক"), "studentCount": ("{count} students", "{count} জন শিক্ষার্থী"), "attendanceAction": ("Attendance", "হাজিরা"),
  "roll": {"NONE": ("Not taken today", "আজ নেওয়া হয়নি"), "DRAFT": ("Draft", "খসড়া"), "SUBMITTED": ("Submitted", "জমা হয়েছে")},
  "todayPeriods": ("Today’s periods", "আজকের পিরিয়ড"), "noPeriodsToday": ("No periods today.", "আজ কোনো পিরিয়ড নেই।"),
  "noTeaching": ("You have no classes assigned yet. Ask the school office to add your teaching assignments.", "আপনাকে এখনো কোনো ক্লাস দেওয়া হয়নি। অফিসকে পাঠদানের দায়িত্ব যোগ করতে বলুন।"),
})
M.setdefault("staff", {}).setdefault("statuses", {}).update({"SUSPENDED": ("Suspended", "স্থগিত"), "ARCHIVED": ("Archived", "আর্কাইভকৃত")})
M["staff"].update({
  "editDetails": ("Edit Details", "তথ্য সম্পাদনা"), "editHint": ("Changing e-mail or mobile here does not change the sign-in of an existing login.", "এখানে ই-মেইল বা মোবাইল বদলালে বিদ্যমান লগইনের সাইন-ইন বদলায় না।"),
  "statusMenu": ("Status", "অবস্থা"), "statusChanged": ("Status changed", "অবস্থা পরিবর্তিত"), "applyStatus": ("Change status", "অবস্থা পরিবর্তন"), "confirmStatus": ("Set {name} to “{status}”?", "{name} এর অবস্থা “{status}” করবেন?"),
  "statusImpact": {
    "ACTIVE": ("Back to work. A suspended login is not restored automatically.", "কাজে ফেরা। স্থগিত লগইন নিজে থেকে চালু হয় না।"), "ON_LEAVE": ("Assignments stay; class access pauses until they are Active again.", "দায়িত্ব থাকবে; সক্রিয় না হওয়া পর্যন্ত ক্লাসে প্রবেশ বন্ধ।"),
    "SUSPENDED": ("Signs them out now and suspends their login. Assignments are kept.", "এখনই সাইন আউট ও লগইন স্থগিত হবে। দায়িত্ব থাকবে।"), "RESIGNED": ("Ends all teaching assignments and suspends their login.", "সব পাঠদানের দায়িত্ব শেষ ও লগইন স্থগিত হবে।"),
    "ARCHIVED": ("Ends all teaching assignments and suspends their login. History is kept.", "সব পাঠদানের দায়িত্ব শেষ ও লগইন স্থগিত হবে। ইতিহাস থাকবে।"),
  },
  "loginRoles": {"TEACHER": ("Teacher", "শিক্ষক"), "CAMPUS_ADMIN": ("Campus admin", "ক্যাম্পাস প্রশাসক"), "ACADEMIC_COORDINATOR": ("Academic coordinator", "একাডেমিক সমন্বয়ক"), "ACCOUNTANT": ("Accountant", "হিসাবরক্ষক"), "ADMISSION_OFFICER": ("Admission officer", "ভর্তি কর্মকর্তা"), "INSTITUTION_ADMIN": ("Institution admin", "প্রতিষ্ঠান প্রশাসক"), "TENANT_OWNER": ("Owner", "মালিক"), "STUDENT": ("Student", "শিক্ষার্থী"), "GUARDIAN": ("Guardian", "অভিভাবক")},
  "account": {
    "title": ("Portal Login / Account", "পোর্টাল লগইন / অ্যাকাউন্ট"), "notLinked": ("No login yet", "এখনো লগইন নেই"), "notLinkedHint": ("Send a link so they choose their own password, or create the login now.", "লিংক পাঠান যাতে তারা নিজে পাসওয়ার্ড দেন, অথবা এখনই লগইন তৈরি করুন।"), "cannotInvite": ("You can’t create a login for this person in their current status.", "বর্তমান অবস্থায় এই ব্যক্তির লগইন তৈরি করা যাবে না।"),
    "openInvite": ("Invited as {role}, until {date}", "{role} হিসেবে আমন্ত্রিত, {date} পর্যন্ত"), "invite": ("Login invite link", "লগইন আমন্ত্রণ লিংক"), "resend": ("New invite link", "নতুন আমন্ত্রণ লিংক"), "cancelInvite": ("Cancel invite", "আমন্ত্রণ বাতিল"), "createNow": ("Create Login Account Now", "এখনই লগইন তৈরি"),
    "role": ("Role", "ভূমিকা"), "inviteTitle": ("Invite {name}", "{name} কে আমন্ত্রণ"), "inviteHint": ("A single-use link, valid 7 days. A new link cancels the old one.", "একবার ব্যবহারযোগ্য লিংক, ৭ দিন কার্যকর। নতুন লিংক পুরোনোটি বাতিল করে।"), "link": ("Invite link", "আমন্ত্রণ লিংক"), "createLink": ("Create link", "লিংক তৈরি"),
    "once": ("Shown only now. Share it privately.", "শুধু এখনই দেখানো হচ্ছে। গোপনে পাঠান।"), "done": ("Done", "সম্পন্ন"), "copy": ("Copy", "কপি"), "copyFailed": ("Couldn’t copy — select the text instead.", "কপি হয়নি — লেখাটি নির্বাচন করুন।"),
    "createTitle": ("Create login for {name}", "{name} এর লগইন তৈরি"), "createHint": ("They can sign in at once, also with their employee ID.", "তারা এখনই সাইন ইন করতে পারবেন, কর্মী আইডি দিয়েও।"), "resetTitle": ("Reset password for {name}", "{name} এর পাসওয়ার্ড রিসেট"), "resetHint": ("Signs them out everywhere.", "সব জায়গা থেকে সাইন আউট হবে।"),
    "password": ("Temporary password", "অস্থায়ী পাসওয়ার্ড"), "passwordHint": ("At least 10 characters", "কমপক্ষে ১০ অক্ষর"), "generate": ("Generate", "তৈরি করুন"), "forceChange": ("Force password reset on first login", "প্রথম লগইনে পাসওয়ার্ড পরিবর্তন বাধ্যতামূলক"),
    "signsInWith": ("Signs in with", "যা দিয়ে সাইন ইন"), "lastLogin": ("Last sign-in", "সর্বশেষ সাইন ইন"), "mustChange": ("Must change password", "পাসওয়ার্ড বদলাতে হবে"), "reset": ("Reset Password", "পাসওয়ার্ড রিসেট"), "suspend": ("Suspend Login", "লগইন স্থগিত"), "reactivate": ("Reactivate Login", "লগইন চালু"),
    "suspendTitle": ("Suspend the login of {name}?", "{name} এর লগইন স্থগিত করবেন?"), "reactivateTitle": ("Reactivate the login of {name}?", "{name} এর লগইন চালু করবেন?"), "suspendHint": ("They are signed out immediately. The staff record is unchanged.", "সঙ্গে সঙ্গে সাইন আউট হবে। কর্মীর রেকর্ড অপরিবর্তিত।"), "reactivateHint": ("They can sign in again.", "তারা আবার সাইন ইন করতে পারবেন।"),
    "loginSuspended": ("Login suspended", "লগইন স্থগিত হয়েছে"), "loginReactivated": ("Login reactivated", "লগইন চালু হয়েছে"),
    "status": {"ACTIVE": ("Active", "সক্রিয়"), "INVITED": ("Invited", "আমন্ত্রিত"), "SUSPENDED": ("Suspended", "স্থগিত"), "REVOKED": ("Removed", "অপসারিত"), "DISABLED": ("Disabled", "নিষ্ক্রিয়")},
  },
})

# ── Phase 11: student logins (Student ID + password, no e-mail / mobile) ──
M["nav"].update({"portalAccount": ("My account", "আমার অ্যাকাউন্ট")})
M["auth"].update({
  "tabStaff": ("Staff & guardians", "কর্মী ও অভিভাবক"), "tabStudent": ("Student", "শিক্ষার্থী"), "subtitleStudent": ("Use your Student ID and password.", "আপনার শিক্ষার্থী আইডি ও পাসওয়ার্ড ব্যবহার করুন।"),
  "forgotStudent": ("Forgot password? Contact your school/college administration to reset your Student ID password.", "পাসওয়ার্ড ভুলে গেছেন? শিক্ষার্থী আইডির পাসওয়ার্ড রিসেট করতে আপনার স্কুল/কলেজ প্রশাসনের সাথে যোগাযোগ করুন।"),
  "forgotStaff": ("Forgot password? Contact your school/college administration.", "পাসওয়ার্ড ভুলে গেছেন? আপনার স্কুল/কলেজ প্রশাসনের সাথে যোগাযোগ করুন।"),
  "newStudent": ("New student?", "নতুন শিক্ষার্থী?"), "activateStudent": ("Activate Student Portal", "শিক্ষার্থী পোর্টাল সক্রিয় করুন"),
})
M["studentLogin"] = {
  "studentId": ("Student ID", "শিক্ষার্থী আইডি"), "studentIdHint": ("On your ID card, e.g. STU-2026-00001", "আইডি কার্ডে আছে, যেমন STU-2026-00001 (ইংরেজিতে)"), "school": ("School code", "প্রতিষ্ঠানের কোড"), "schoolHint": ("From your school, e.g. dhaka-ideal. Needed only if another school uses the same ID.", "প্রতিষ্ঠান থেকে জানুন, যেমন dhaka-ideal। অন্য প্রতিষ্ঠানে একই আইডি থাকলেই কেবল দরকার।"),
  "fullName": ("Full name", "পূর্ণ নাম"), "fullNameHint": ("Exactly as registered at your school (English or Bangla)", "প্রতিষ্ঠানে যেভাবে নিবন্ধিত (ইংরেজি বা বাংলা)"), "choosePassword": ("Choose a password", "পাসওয়ার্ড দিন"), "confirmPassword": ("Confirm password", "পাসওয়ার্ড নিশ্চিত করুন"), "passwordHint": ("At least 10 characters", "কমপক্ষে ১০ অক্ষর"),
  "firstTime": ("First time here?", "প্রথমবার?"), "activateTitle": ("Activate Student Portal", "শিক্ষার্থী পোর্টাল সক্রিয় করুন"), "activateHint": ("Enter your full name and Student ID as your school registered them, then choose a password. No email or phone needed.", "প্রতিষ্ঠানে নিবন্ধিত পূর্ণ নাম ও শিক্ষার্থী আইডি লিখে পাসওয়ার্ড দিন। ই-মেইল বা ফোন লাগবে না।"), "activate": ("Activate portal", "পোর্টাল সক্রিয় করুন"), "alreadyActive": ("Already activated? Sign in", "আগেই সক্রিয়? সাইন ইন করুন"),
  "wrongLogin": ("The Student ID or password is incorrect. If you haven’t activated your portal yet, do that first.", "শিক্ষার্থী আইডি বা পাসওয়ার্ড সঠিক নয়। পোর্টাল সক্রিয় না করে থাকলে আগে তা করুন।"), "noMatch": ("The full name and Student ID don’t match our records. Check them, or try again later if you made several attempts.", "পূর্ণ নাম ও শিক্ষার্থী আইডি আমাদের রেকর্ডের সাথে মেলেনি। যাচাই করুন; কয়েকবার চেষ্টা করে থাকলে পরে আবার চেষ্টা করুন।"),
  "schoolRequired": ("More than one school uses this Student ID. Enter your school code too.", "একাধিক প্রতিষ্ঠানে এই আইডি আছে। প্রতিষ্ঠানের কোডও লিখুন।"), "tooMany": ("Too many attempts. Wait a minute and try again.", "অনেকবার চেষ্টা হয়েছে। এক মিনিট পরে চেষ্টা করুন।"), "failed": ("Something went wrong. Please try again.", "কিছু সমস্যা হয়েছে। আবার চেষ্টা করুন।"),
  "invalid": {"fullName": ("Enter your full name.", "পূর্ণ নাম লিখুন।"), "studentId": ("Enter your Student ID, e.g. STU-2026-00001.", "শিক্ষার্থী আইডি লিখুন, যেমন STU-2026-00001।"), "school": ("Use the code your school gave you, e.g. dhaka-ideal.", "প্রতিষ্ঠানের দেওয়া কোড লিখুন, যেমন dhaka-ideal।"), "password": ("Use 10 to 128 characters.", "১০ থেকে ১২৮ অক্ষর ব্যবহার করুন।"), "passwordRequired": ("Enter your password.", "পাসওয়ার্ড লিখুন।")},
  "account": ("My account", "আমার অ্যাকাউন্ট"), "profile": ("Profile", "প্রোফাইল"), "name": ("Name", "নাম"), "signsInWith": ("Signs in with", "যা দিয়ে সাইন ইন"), "lastLogin": ("Last sign-in", "সর্বশেষ সাইন ইন"),
  "cardTitle": ("Portal Login & Password", "পোর্টাল লগইন ও পাসওয়ার্ড"), "status": {"ACTIVE": ("Active", "সক্রিয়"), "SUSPENDED": ("Suspended", "স্থগিত"), "NOT_ACTIVATED": ("Not Activated", "সক্রিয় নয়")}, "mustChange": ("Must change password", "পাসওয়ার্ড বদলাতে হবে"),
  "notActivatedHint": ("The student can activate with their full name and Student ID from the sign-in page, or through an invitation link below.", "শিক্ষার্থী সাইন ইন পাতা থেকে পূর্ণ নাম ও শিক্ষার্থী আইডি দিয়ে, অথবা নিচের আমন্ত্রণ লিংকে সক্রিয় করতে পারবেন।"),
  "reset": ("Reset Student Password", "শিক্ষার্থীর পাসওয়ার্ড রিসেট"), "resetTitle": ("Reset password for {name}", "{name} এর পাসওয়ার্ড রিসেট"), "resetHint": ("Signs the student out everywhere. Give them the temporary password in person.", "সব জায়গা থেকে সাইন আউট হবে। অস্থায়ী পাসওয়ার্ডটি সরাসরি দিন।"),
  "tempPassword": ("Temporary password", "অস্থায়ী পাসওয়ার্ড"), "modeGenerate": ("Generate a strong password", "শক্তিশালী পাসওয়ার্ড তৈরি করুন"), "modeCustom": ("Set a custom password", "নিজে পাসওয়ার্ড দিন"), "forceChange": ("Student must change it on next sign-in", "পরের সাইন ইনে বদলানো বাধ্যতামূলক"), "once": ("Shown only now. Share it privately.", "শুধু এখনই দেখানো হচ্ছে। গোপনে দিন।"), "done": ("Done", "সম্পন্ন"),
}

def split(node, idx):
    return {k: (split(v, idx) if isinstance(v, dict) else v[idx]) for k, v in node.items()}

root = pathlib.Path(__file__).resolve().parent.parent / "messages"
for lang, idx in (("en", 0), ("bn", 1)):
    path = root / f"{lang}.json"
    data = json.loads(path.read_text())
    for ns, tree in split(M, idx).items():
        data.setdefault(ns, {}).update(tree)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
print("messages written")
