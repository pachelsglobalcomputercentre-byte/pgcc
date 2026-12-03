/* =========================================================
   PGCC INSTITUTE — FIXED PAGE CONTENT
   Courses, news, totals, students, tutors, payments and exams
   are NOT here: they come from the server.

   Still placeholder content, waiting for the school's own:
     testimonials, adminInstructors — sample people; they leave the site
                        as soon as a student or tutor posts a real comment
     gallery          — stock photos, replaced automatically as soon
                        as the admin uploads photos (Admin → Gallery)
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

  adminInstructors: [
    { name: "Grace Imarhiagbe", id: "PGCC/INS/2021/07", dept: "Software Engineering", students: 86, rating: 4.9, avatar: "https://i.pravatar.cc/100?img=47" },
    { name: "Michael Uyi", id: "PGCC/INS/2022/11", dept: "Data & Analytics", students: 64, rating: 4.8, avatar: "https://i.pravatar.cc/100?img=52" },
    { name: "Faith Aigbogun", id: "PGCC/INS/2020/03", dept: "Business & Marketing", students: 91, rating: 4.7, avatar: "https://i.pravatar.cc/100?img=36" },
    { name: "David Ehis", id: "PGCC/INS/2023/14", dept: "IT Infrastructure", students: 47, rating: 4.6, avatar: "https://i.pravatar.cc/100?img=60" },
    { name: "Rita Osaigbovo", id: "PGCC/INS/2019/02", dept: "Design", students: 58, rating: 4.9, avatar: "https://i.pravatar.cc/100?img=41" }
  ],

  gallery: [
    "https://images.unsplash.com/photo-1531482615713-2afd69097998?auto=format&fit=crop&w=700&q=80",
    "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=500&q=80",
    "https://images.unsplash.com/photo-1523240795612-9a054b0db644?auto=format&fit=crop&w=500&q=80",
    "https://images.unsplash.com/photo-1552664730-d307ca884978?auto=format&fit=crop&w=500&q=80",
    "https://images.unsplash.com/photo-1571260899304-425eee4c7efc?auto=format&fit=crop&w=500&q=80",
    "https://images.unsplash.com/photo-1573164713988-8665fc963095?auto=format&fit=crop&w=700&q=80",
    "https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=500&q=80",
    "https://images.unsplash.com/photo-1504384308090-c894fdcc538d?auto=format&fit=crop&w=500&q=80"
  ],

  faqs: [
    { q: "Do I need prior computer knowledge to enroll?", a: "No. Our beginner courses start from the absolute basics. Each course on the Courses page shows its level." },
    { q: "Are classes physical, online, or both?", a: "Both. Some courses are taught at our Benin City campus and others online through the Student Portal. Each course on the Courses page shows which one it is." },
    { q: "How do I get my certificate?", a: "Finish every module, write your module exams and the final exam, then print your statement of result from the Student Portal. The school office will tell you about collecting your certificate." },
    { q: "Can I pay in installments?", a: "Yes, most courses support a two-installment payment plan. Speak with admissions during your application for details." },
    { q: "What is the AI Learning Assistant?", a: "It's a built-in study helper available to every student, answering questions about your lessons and giving extra practice, any time of day." }
  ],

  aiTutorSeed: [
    { from: "ai", text: "Hi John! I'm your AI Tutor. Ask me anything about your lessons — HTML, CSS, JavaScript, or your other courses." }
  ]
};
