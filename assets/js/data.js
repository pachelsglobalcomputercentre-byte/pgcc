/* =========================================================
   PGCC INSTITUTE — FIXED PAGE CONTENT
   Courses, news, totals, students, tutors, payments and exams
   are NOT here: they come from the server.

   Still placeholder content, waiting for the school's own:
     testimonials     — sample people; they leave the site as soon as a
                        student or tutor posts a real comment

   The school's own:
     gallery          — real photos of the school (assets/img/gallery).
                        Photos uploaded in Admin → Gallery show before them.
   aiTutorSeed belongs to the AI Tutor, which is not built yet.
   ========================================================= */

const FALLBACK_IMG = 'https://placehold.co/400x400/0f2e1d/ffffff?text=PGCC';
const ONERR = `this.onerror=null;this.src='${FALLBACK_IMG}';`;

const PGCC_DATA = {

  testimonials: [
    { name: "Blessing Osagie", role: "Web Development Graduate", avatar: "https://i.pravatar.cc/100?img=32", quote: "PGCC took me from knowing nothing about computers to building my own websites. My instructor never gave up on me." },
    { name: "Kelvin Aiyedun", role: "Cybersecurity Student", avatar: "https://i.pravatar.cc/100?img=51", quote: "The hands-on labs are the best part. I was doing real network troubleshooting in my second week." },
    { name: "Precious Uwagboe", role: "Digital Marketing Graduate", avatar: "https://i.pravatar.cc/100?img=45", quote: "I run ads for three local businesses now, all because of what I learned here. Worth every naira." },
    { name: "Samuel Ehizele", role: "Data Analysis Student", avatar: "https://i.pravatar.cc/100?img=14", quote: "Small class sizes meant I could actually ask questions. The AI Tutor helps me practice at night too." },
    { name: "Faith Okoro", role: "Graphic Design Graduate", avatar: "https://i.pravatar.cc/100?img=29", quote: "My portfolio from PGCC got me freelance clients before I even graduated." }
  ],

  gallery: [
    { url: "assets/img/gallery/laptop-row.jpg", caption: "Laptops set up for practice" },
    { url: "assets/img/gallery/photocopier-and-desktop.jpg", caption: "Photocopier and desktop computer" },
    { url: "assets/img/gallery/desktop-and-printer.jpg", caption: "Desktop, laptop and printer" },
    { url: "assets/img/gallery/laptops-on-desk.jpg", caption: "Laptops on the work desk" }
  ],

  faqs: [
    { q: "Do I need prior computer knowledge to enroll?", a: "No. Our beginner courses start from the absolute basics. Each course on the Courses page shows its level." },
    { q: "Are classes physical, online, or both?", a: "Both. Some courses are taught at our Benin City campus, some online through the Student Portal, and some both ways, so you choose online or physical when you apply. Each course on the Courses page shows its training mode." },
    { q: "How do I get my certificate?", a: "Finish every module, write your module exams and the final exam, then print your statement of result from the Student Portal. The school office will tell you about collecting your certificate." },
    { q: "Can I pay in installments?", a: "Yes, most courses support a two-installment payment plan. Speak with admissions during your application for details." },
    { q: "What is the AI Learning Assistant?", a: "It's a built-in study helper available to every student, answering questions about your lessons and giving extra practice, any time of day." }
  ],

  aiTutorSeed: [
    { from: "ai", text: "Hi John! I'm your AI Tutor. Ask me anything about your lessons — HTML, CSS, JavaScript, or your other courses." }
  ]
};
