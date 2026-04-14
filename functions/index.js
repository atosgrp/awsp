const { beforeUserCreated } = require("firebase-functions/v2/identity");

/**
 * Blocking trigger that ensures only users with @atos.net email addresses
 * can create accounts in the Firebase project.
 */
exports.beforeCreate = beforeUserCreated((event) => {
  const user = event.data;
  
  if (!user.email) {
    throw new Error("Email is required.");
  }

  const email = user.email.toLowerCase();
  
  // If the email domain doesn't match, block the account creation
  if (!email.endsWith("@atos.net") && !email.endsWith("@eviden.com")) {
    console.log(`Blocking user creation for unauthorized email: ${email}`);
    throw new Error("Only @atos.net or @eviden.com emails are allowed.");
  }
  
  console.log(`Allowing user creation for: ${email}`);
});
