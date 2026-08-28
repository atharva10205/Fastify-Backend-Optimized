const firstNames = ['Aarav', 'Diya', 'Rohan', 'Isha', 'Kabir', 'Meera', 'Arjun', 'Sara', 'Vihaan', 'Ananya']
const lastNames = ['Sharma', 'Patel', 'Reddy', 'Gupta', 'Nair', 'Iyer', 'Khan', 'Singh', 'Verma', 'Rao']
const cities = ['Mumbai', 'Delhi', 'Bengaluru', 'Chennai', 'Pune', 'Hyderabad', 'Kolkata', 'Ahmedabad']

function randomFrom(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

export function generateUsers(count = 10000) {
  const users = []
  for (let i = 1; i <= count; i++) {
    const first = randomFrom(firstNames)
    const last = randomFrom(lastNames)
    users.push({
      id: i,
      name: `${first} ${last}`,
      email: `${first.toLowerCase()}.${last.toLowerCase()}${i}@example.com`,
      age: 18 + Math.floor(Math.random() * 45),
      city: randomFrom(cities)
    })
  }
  return users
}
