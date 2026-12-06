// Stand-in for the machine's heavy-remote script: prints its words as JSON, one line on stderr, exits with the number its first word names ("hang" never ends).
const a = process.argv.slice(2);
if (a[0] === 'hang') setInterval(() => {}, 1000);
else { console.log(JSON.stringify(a)); console.error('fake stderr line'); process.exit(Number(a[0]) || 0); }
