# Fieldwork Supply checkout

## Cart {#cart}
Screen: index.html

## Delivery {#delivery}
Screen: delivery.html

## Checkout {#checkout}
Screen: checkout.html

## Order confirmed {#confirmed}
Screen: order-confirmed.html

## Payment failed {#failed}
Screen: payment-failed.html

## Order status {#status}
Screen: Order status

## Contact support {#support}

## Reserve stock {#reserve}
Type: business

Cart -> Delivery : Continue to delivery
Delivery -> Checkout : Save delivery details
Checkout -> Order confirmed : Payment accepted
Checkout -> Payment failed : Card declined
Payment failed -> Checkout : Retry payment
Payment failed -> Contact support : Ask for help
Order confirmed -> Reserve stock : Hold inventory
Reserve stock -> Order status : Send tracking
