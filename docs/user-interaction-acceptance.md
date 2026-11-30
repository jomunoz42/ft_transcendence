# User interaction evaluation (#52)

Run the normal HTTPS application with one backend worker. Use two fresh accounts in separate browser profiles so each has its own session cookie. No special seed data is needed.

1. Register and sign in as Alice and Bob. In Alice's **Friends** page, open **Add friend**, find Bob, and send a request. In Bob's **Friends** page, accept it. Refresh both pages and confirm each friends list shows the other person.
2. From Alice's friends list, select **View profile** for Bob and confirm his profile information appears. Return to **Friends** and select **Message** for Bob. The empty conversation should show a composer.
3. Keep Bob signed in in the second browser profile and open Alice's conversation from Bob's friends list. Send a message from Alice. Bob's open conversation should update through the existing WebSocket invalidation and REST refresh. Reply from Bob and verify Alice sees it. Refresh both browser tabs and verify both messages remain in order.
4. Remove Bob from Alice's friends list. Reload the open conversation URL: the history remains, but sending is disabled. A direct POST after removal should return 403. With no session, a conversation GET should return 401. A third account cannot use Alice and Bob's message IDs as a history cursor (404).

The focused frontend tests cover chat rendering, empty/loading and error states, pagination, input validation, text-only rendering, send failures, WebSocket refresh signals and history reload. The backend messaging tests cover authorization, blocking and persistence. A final manual pass should confirm the browser UI in two independent profiles, keyboard navigation and a clean browser console on the intended deployment.
